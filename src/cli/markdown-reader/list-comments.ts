import type { ArtifactShareCommentsResult } from '../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { REMOTE_ARTIFACT_INPUT_ENV } from '../../shared/artifacts/artifact-cli-bridge'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import { placeOfNote, type NotePlace } from '../../shared/markdown-reader/note-place'
import { SHARE_NOTE_ID_PREFIX } from '../../shared/markdown-reader/share-note'
import type { HandlerContext } from '../dispatch/dispatch'
import { rejectRemoteSelectionFlags } from '../dispatch/remote-selection-flag-rejection'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { formatArtifactShareComments } from '../self-hosted-artifacts/artifact-share-cli-format'
import { readReaderComments } from '../self-hosted-artifacts/artifact-share-cli-handlers'
import { resolveArtifactShareCliFileTarget } from '../self-hosted-artifacts/artifact-share-cli-target'
import {
  formatWorkspaceComments,
  workspaceComment,
  type WorkspaceComment
} from './workspace-comment'
import { pathInWorkspace, readCurrentWorkspace, type CurrentWorkspace } from './workspace-notes'

export const COMMENT_STATUSES = ['all', 'unresolved', 'resolved'] as const
type Wanted = (typeof COMMENT_STATUSES)[number]

function wantedStatus({ flags }: HandlerContext): Wanted {
  const value = flags.get('status') ?? 'all'
  const wanted = COMMENT_STATUSES.find((status) => status === value)
  if (!wanted) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown status ${String(value)}. Use --status ${COMMENT_STATUSES.join(', --status ')}.`
    )
  }
  return wanted
}

const isWanted = (isResolved: boolean, wanted: Wanted): boolean =>
  wanted === 'all' || isResolved === (wanted === 'resolved')

/** An HTML page has its own search, which the readers' comments on it come with. */
const placesOf = (path: string, notes: readonly DiffComment[]): NotePlace[] =>
  /\.html?$/i.test(path) ? [] : notes.map(placeOfNote)

const none = (wanted: Wanted, where: string): string =>
  `No ${wanted === 'all' ? '' : `${wanted} `}comments ${where}.`

/** What people wrote on documents of the workspace, with the lines it is about as the files are now. */
export async function listComments(ctx: HandlerContext): Promise<void> {
  rejectRemoteSelectionFlags(ctx.flags, 'comment commands; run them in the workspace itself.')
  const wanted = wantedStatus(ctx)
  const isOneFile = ctx.flags.has('file') || Boolean(process.env[REMOTE_ARTIFACT_INPUT_ENV])
  await (isOneFile ? listOnFile(ctx, wanted) : listInWorkspace(ctx, wanted))
}

async function listOnFile(ctx: HandlerContext, wanted: Wanted): Promise<void> {
  const file = ctx.flags.get('file')
  const { sourcePath } = resolveArtifactShareCliFileTarget(
    process.env,
    ctx.cwd,
    typeof file === 'string' ? file : undefined
  )
  const workspace = await readCurrentWorkspace(ctx).catch((error: unknown) => {
    // Having no single workspace here must not hide what readers wrote.
    if (error instanceof RuntimeClientError && error.code.startsWith('selector_')) {
      return null
    }
    throw error
  })
  const path = workspace && pathInWorkspace(workspace.path, sourcePath)
  const notes = path
    ? workspace.notes.filter(
        ({ filePath, resolved }) => filePath === path && isWanted(Boolean(resolved), wanted)
      )
    : undefined
  const { response, markdown } = await readReaderComments(ctx, placesOf(sourcePath, notes ?? []))
  const { noteLines, ...shared } = response.result
  const workspaceComments = notes?.map((note, index) => workspaceComment(note, noteLines?.[index]))
  const kept = new Map(workspaceComments?.map(({ id }) => [id, id]))
  const result = {
    ...shared,
    comments: shared.comments
      .filter(({ resolvedAt }) => isWanted(Boolean(resolvedAt), wanted))
      .map((comment) => {
        const workspaceCommentId = kept.get(SHARE_NOTE_ID_PREFIX + comment.id)
        return { ...comment, ...(workspaceCommentId && { workspaceCommentId }) }
      }),
    ...(workspaceComments && { workspaceComments })
  }
  printResult({ ...response, result }, ctx.json, () => {
    const elsewhere = result.comments.filter(({ workspaceCommentId }) => !workspaceCommentId)
    const parts = [
      ...(elsewhere.length > 0
        ? [formatArtifactShareComments({ ...result, comments: elsewhere }, markdown)]
        : []),
      ...(workspaceComments?.length ? [formatWorkspaceComments(workspaceComments)] : [])
    ]
    return parts.length > 0
      ? parts.join('\n\n')
      : none(wanted, `on this file on ${result.host.label}`)
  })
}

async function listInWorkspace(ctx: HandlerContext, wanted: Wanted): Promise<void> {
  const workspace = await readCurrentWorkspace(ctx)
  const notes = workspace.notes.filter(({ resolved }) => isWanted(Boolean(resolved), wanted))
  const workspaceComments: WorkspaceComment[] = []
  for (const path of new Set(notes.map(({ filePath }) => filePath))) {
    const onFile = notes.filter(({ filePath }) => filePath === path)
    workspaceComments.push(...(await withLines(ctx, workspace, path, onFile)))
  }
  printResult({ ...workspace.response, result: { workspaceComments } }, ctx.json, () =>
    workspaceComments.length > 0
      ? formatWorkspaceComments(workspaceComments)
      : none(wanted, 'on documents in this workspace')
  )
}

async function withLines(
  { client }: HandlerContext,
  workspace: CurrentWorkspace,
  path: string,
  notes: readonly DiffComment[]
): Promise<WorkspaceComment[]> {
  const places = placesOf(path, notes)
  if (places.length === 0) {
    return notes.map((note) => workspaceComment(note))
  }
  const target = resolveArtifactShareCliFileTarget(process.env, workspace.path, path)
  // One file that is gone must not hide the comments on the others.
  const lines = await client
    .call<ArtifactShareCommentsResult>('artifactShare.comments', { ...target, places })
    .then(
      ({ result }) => result.noteLines,
      () => undefined
    )
  return notes.map((note, index) => workspaceComment(note, lines?.[index]))
}
