import type { ArtifactShareCommentRateLimiter } from './artifact-share-comment-rate'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { currentMarkdownRevision } from './artifact-share-markdown-revision'
import { verifyHtmlSourceFile } from '../html-source-verification'
import type { z } from 'zod'
import {
  ARTIFACT_SHARE_COMMENT_LIMITS,
  ArtifactShareCommentEdit,
  ArtifactShareCommentInput
} from '../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { readArtifactShareWorkspaces } from '../store/artifact-share-records'
import {
  addArtifactShareComment,
  ArtifactShareCommentsFullError,
  ArtifactShareConflict,
  deleteArtifactShareComments,
  editArtifactShareComment,
  readArtifactShareComments,
  type ArtifactShareCommentTarget
} from '../store/artifact-share-comments'
import { resolveArtifactShareRequestFile } from './artifact-share-request-path'

export const ARTIFACT_SHARE_MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown'])

export const ARTIFACT_SHARE_HTML_EXTENSIONS = new Set(['.html', '.htm'])

type CommentsOutcome = { status: number }

function sendJson(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  value: unknown
): CommentsOutcome {
  const body = JSON.stringify(value)
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Content-Security-Policy', "default-src 'none'")
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Length', Buffer.byteLength(body))
  response.end(request.method === 'HEAD' ? undefined : body)
  return { status }
}

/** A same-page fetch carries this host as its origin; anything else is another site posting blind. */
function isSameOriginWrite(request: IncomingMessage): boolean {
  const site = request.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin') {
    return false
  }
  const origin = request.headers.origin
  return origin === undefined || origin === `http://${request.headers.host ?? ''}`
}

function readLimitedBody(request: IncomingMessage, limit: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        request.removeAllListeners('data')
        request.resume()
        resolve(null)
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

async function resolveCommentTarget(
  home: string,
  token: string,
  segments: readonly string[]
): Promise<ArtifactShareCommentTarget | null> {
  const workspace = readArtifactShareWorkspaces(home).find((candidate) => candidate.token === token)
  const file = workspace
    ? await resolveArtifactShareRequestFile(workspace.rootPath, segments)
    : null
  if (!workspace || !file) {
    return null
  }
  const extension = extname(file.relativePath).toLowerCase()
  return ARTIFACT_SHARE_MARKDOWN_EXTENSIONS.has(extension) ||
    ARTIFACT_SHARE_HTML_EXTENSIONS.has(extension)
    ? { rootPath: workspace.rootPath, relativePath: file.relativePath }
    : null
}

/** Reader comments on a shared document: the only request the share server accepts a body for. */
export async function handleArtifactShareCommentsRequest(input: {
  home: string
  request: IncomingMessage
  response: ServerResponse
  token: string
  segments: readonly string[]
  html: boolean
  allowWrite: ArtifactShareCommentRateLimiter
  now: () => Date
}): Promise<CommentsOutcome> {
  const { request, response } = input
  if (request.method === 'GET' || request.method === 'HEAD') {
    const target = await resolveCommentTarget(input.home, input.token, input.segments)
    return target &&
      (!input.html ||
        ARTIFACT_SHARE_HTML_EXTENSIONS.has(extname(target.relativePath).toLowerCase()))
      ? sendJson(request, response, 200, {
          comments: await readArtifactShareComments(input.home, target)
        })
      : sendJson(request, response, 404, { error: 'not-found' })
  }
  const writes = new Set(['POST', 'PATCH', 'DELETE'])
  if (!writes.has(request.method ?? '')) {
    response.setHeader('Allow', 'GET, HEAD, POST, PATCH, DELETE')
    return sendJson(request, response, 405, { error: 'method-not-allowed' })
  }
  if (
    request.method !== 'DELETE' &&
    !String(request.headers['content-type'] ?? '').startsWith('application/json')
  ) {
    return sendJson(request, response, 415, { error: 'json-required' })
  }
  if (!isSameOriginWrite(request)) {
    return sendJson(request, response, 403, { error: 'cross-origin' })
  }
  const now = input.now()
  if (!input.allowWrite(request.socket.remoteAddress ?? 'unknown', now.getTime())) {
    return sendJson(request, response, 429, { error: 'rate-limited' })
  }
  if (request.method !== 'POST') {
    try {
      return await changeComment({ ...input, now })
    } catch (error) {
      if (error instanceof ArtifactShareConflict) {
        return sendJson(request, response, 409, { error: 'conflict' })
      }
      throw error
    }
  }
  const parsed = await readJsonBody(request, ArtifactShareCommentInput)
  if ('status' in parsed) {
    return sendJson(request, response, parsed.status, { error: parsed.error })
  }
  const target = await resolveCommentTarget(input.home, input.token, input.segments)
  if (!target) {
    return sendJson(request, response, 404, { error: 'not-found' })
  }
  if (
    input.html !== ARTIFACT_SHARE_HTML_EXTENSIONS.has(extname(target.relativePath).toLowerCase()) ||
    (input.html && (parsed.data.anchorContext?.markdown || parsed.data.anchorContext?.image)) ||
    (!input.html &&
      (!parsed.data.startLine ||
        parsed.data.anchorContext?.html ||
        parsed.data.anchorContext?.markdown?.original))
  ) {
    return sendJson(request, response, 400, { error: 'invalid-comment' })
  }
  const operation = request.headers['x-orca-operation']
  if (
    !input.html &&
    (operation !== undefined ||
      parsed.data.anchorContext?.markdown ||
      parsed.data.anchorContext?.image)
  ) {
    if (
      typeof operation !== 'string' ||
      (parsed.data.anchorContext?.markdown && !parsed.data.quote)
    ) {
      return sendJson(request, response, 400, { error: 'invalid-comment' })
    }
    if (!(await currentMarkdownRevision(target, request.headers['x-orca-source']))) {
      return sendJson(request, response, 409, { error: 'document-changed' })
    }
  }
  if (input.html) {
    if (
      !parsed.data.quote ||
      !parsed.data.anchorContext?.html ||
      parsed.data.anchorContext.html.original ||
      typeof operation !== 'string' ||
      !/^\d{13}-[a-f0-9]{32}$/.test(operation)
    ) {
      return sendJson(request, response, 400, { error: 'invalid-comment' })
    }
    Object.assign(parsed.data, await savedLines(target, parsed.data))
  }
  try {
    const comment = await addArtifactShareComment(
      input.home,
      target,
      parsed.data,
      now,
      typeof operation === 'string' ? operation : undefined
    )
    return sendJson(request, response, 201, { comment })
  } catch (error) {
    if (error instanceof ArtifactShareConflict) {
      return sendJson(request, response, 409, { error: 'conflict' })
    }
    if (error instanceof ArtifactShareCommentsFullError) {
      return sendJson(request, response, 409, { error: 'too-many-comments' })
    }
    throw error
  }
}

async function savedLines(
  target: ArtifactShareCommentTarget,
  anchor: Pick<ArtifactShareCommentInput, 'anchorContext' | 'quote'>
) {
  const [source] = await verifyHtmlSourceFile(join(target.rootPath, target.relativePath), [
    { quote: anchor.quote, anchorContext: anchor.anchorContext }
  ])
  const range = source?.currentSource.state === 'verified' ? source.currentSource.range : null
  return { startLine: range?.startLine ?? 0, endLine: range?.endLine ?? 0 }
}

async function readJsonBody<T>(
  request: IncomingMessage,
  schema: z.ZodType<T>
): Promise<{ data: T } | { status: number; error: string }> {
  const raw = await readLimitedBody(request, ARTIFACT_SHARE_COMMENT_LIMITS.requestBytes)
  if (raw === null) {
    return { status: 413, error: 'too-large' }
  }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { status: 400, error: 'invalid-json' }
  }
  const parsed = schema.safeParse(json)
  return parsed.success ? { data: parsed.data } : { status: 400, error: 'invalid-comment' }
}

/** PATCH edits and DELETE removes `?id=`; any reader with the link may, as no comment has an owner. */
async function changeComment(input: {
  html: boolean
  home: string
  request: IncomingMessage
  response: ServerResponse
  token: string
  segments: readonly string[]
  now: Date
}): Promise<CommentsOutcome> {
  const { request, response } = input
  const id = new URL(request.url ?? '/', 'http://artifact-share.invalid').searchParams.get('id')
  if (!id) {
    return sendJson(request, response, 400, { error: 'comment-id-required' })
  }
  const target = await resolveCommentTarget(input.home, input.token, input.segments)
  if (!target) {
    return sendJson(request, response, 404, { error: 'not-found' })
  }
  const expected = request.headers['x-orca-version']
  const version = typeof expected === 'string' ? expected : undefined
  if (
    input.html !== ARTIFACT_SHARE_HTML_EXTENSIONS.has(extname(target.relativePath).toLowerCase()) ||
    !version
  ) {
    return sendJson(request, response, 409, { error: 'conflict' })
  }
  if (request.method === 'DELETE') {
    const removed = await deleteArtifactShareComments(input.home, target, new Set([id]), version)
    return removed.length > 0
      ? sendJson(request, response, 200, { deleted: id })
      : sendJson(request, response, 404, { error: 'not-found' })
  }
  const parsed = await readJsonBody(request, ArtifactShareCommentEdit)
  if ('status' in parsed) {
    return sendJson(request, response, parsed.status, { error: parsed.error })
  }
  const { position } = parsed.data
  if (
    position &&
    (input.html
      ? !position.anchorContext.html ||
        position.anchorContext.html.original ||
        position.anchorContext.markdown
      : !position.anchorContext.markdown ||
        position.anchorContext.markdown.original ||
        position.anchorContext.html ||
        !position.range?.startLine)
  ) {
    return sendJson(request, response, 400, { error: 'invalid-comment' })
  }
  if (
    position &&
    !input.html &&
    !(await currentMarkdownRevision(target, request.headers['x-orca-source']))
  ) {
    return sendJson(request, response, 409, { error: 'document-changed' })
  }
  const range = position && (input.html ? await savedLines(target, position) : position.range)
  const comment = await editArtifactShareComment(input.home, target, {
    id,
    position:
      position && range
        ? { quote: position.quote, anchorContext: position.anchorContext, ...range }
        : undefined,
    body: parsed.data.body,
    version,
    now: input.now
  })
  return comment
    ? sendJson(request, response, 200, { comment })
    : sendJson(request, response, 404, { error: 'not-found' })
}
