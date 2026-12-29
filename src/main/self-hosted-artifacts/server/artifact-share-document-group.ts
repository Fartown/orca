import { open, readdir, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { documentTitle } from '../../../shared/markdown-reader/title-line'
import { parentFolder, sharedDocumentGroup } from '../../../shared/markdown-reader/document-group'
import { isDeniedArtifactSharePath } from '../../../shared/self-hosted-artifacts/artifact-share-denied-paths'
import type { ArtifactShareDocuments } from '../../../shared/self-hosted-artifacts/artifact-share-documents-contract'
import {
  collectMarkdownDocuments,
  MARKDOWN_DOCUMENT_LISTING_ARGS
} from '../../../shared/file-listing/node-markdown-document-listing'
import { MarkdownDocumentListingCapacityError } from '../../../shared/file-listing/markdown-document-listing-limits'
import { spawnBundledRipgrep } from '../../ripgrep/bundled-ripgrep-spawn'
import { stopBundledRipgrep } from '../../ripgrep/bundled-ripgrep-stop'
import { resolveBundledRipgrepWslRouting } from '../../ripgrep/bundled-ripgrep-wsl-routing'
import { readArtifactShareComments } from '../store/artifact-share-comments'
import { readArtifactShareWorkspaces } from '../store/artifact-share-records'
import { ARTIFACT_SHARE_MARKDOWN_EXTENSIONS } from './artifact-share-comments-endpoint'
import { resolveArtifactShareRequestFile } from './artifact-share-request-path'

// Readers opening pages one after another must not walk the workspace each time.
const LISTING_KEPT_MS = 5_000
const listings = new Map<string, { at: number; paths: Promise<string[]> }>()

const TITLE_BYTES = 8 * 1024
const MAX_TITLES = 2_000
const titles = new Map<string, { modifiedAt: number; title: string | null }>()

async function readTitle(path: string, modifiedAt: number): Promise<string | null> {
  const known = titles.get(path)
  if (known?.modifiedAt === modifiedAt) {
    return known.title
  }
  const file = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(TITLE_BYTES), 0, TITLE_BYTES, 0)
    const title = documentTitle(buffer.subarray(0, bytesRead).toString('utf8'))
    if (titles.size >= MAX_TITLES) {
      titles.clear()
    }
    titles.set(path, { modifiedAt, title })
    return title
  } finally {
    await file.close()
  }
}

const isShareable = (path: string): boolean =>
  ARTIFACT_SHARE_MARKDOWN_EXTENSIONS.has(extname(path).toLowerCase()) &&
  !path.split('/').some((segment) => segment.startsWith('.')) &&
  !isDeniedArtifactSharePath(path)

async function searchPaths(rootPath: string): Promise<string[]> {
  const { wslDistro, wslDistroForOutput } = resolveBundledRipgrepWslRouting(rootPath, undefined)
  const child = spawnBundledRipgrep(MARKDOWN_DOCUMENT_LISTING_ARGS, {
    cwd: rootPath,
    wslDistro,
    wslDistroForOutput,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const inWsl = Boolean(wslDistroForOutput)
  const documents = await collectMarkdownDocuments(child, rootPath, inWsl, undefined, {
    allowPartialListing: true,
    stopProcess: () => stopBundledRipgrep(child, inWsl)
  })
  return documents.map(({ relativePath }) => relativePath).filter(isShareable)
}

function listPaths(rootPath: string): Promise<string[]> {
  const now = Date.now()
  for (const [root, { at }] of listings) {
    if (now - at > LISTING_KEPT_MS) {
      listings.delete(root)
    }
  }
  const known = listings.get(rootPath)
  if (known) {
    return known.paths
  }
  const paths = searchPaths(rootPath)
  listings.set(rootPath, { at: now, paths })
  return paths
}

const isTooMany = (error: unknown): boolean => error instanceof MarkdownDocumentListingCapacityError

/** Whether the page of this file can list only the documents in the same folder. */
export async function hasTooManyDocuments(
  rootPath: string,
  relativePath: string
): Promise<boolean> {
  return isShareable(relativePath) && listPaths(rootPath).then(() => false, isTooMany)
}

/** What is beside the document, when the workspace is too large to be listed. */
async function listFolder(rootPath: string, folder: string): Promise<string[]> {
  const entries = await readdir(join(rootPath, folder), { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map(({ name }) => (folder ? `${folder}/${name}` : name))
    .filter(isShareable)
}

/** Names only the group of a document that the link already opens; null when it opens none. */
export async function readSharedDocumentGroup(
  home: string,
  request: { token: string; segments: readonly string[] }
): Promise<ArtifactShareDocuments | null> {
  const workspace = readArtifactShareWorkspaces(home).find(({ token }) => token === request.token)
  const file =
    workspace && (await resolveArtifactShareRequestFile(workspace.rootPath, request.segments))
  if (!workspace || !file || !isShareable(file.relativePath)) {
    return null
  }
  const { rootPath } = workspace
  let tooManyDocuments = false
  const paths = await listPaths(rootPath).catch((error: unknown) => {
    tooManyDocuments = isTooMany(error)
    return listFolder(rootPath, parentFolder(file.relativePath))
  })
  const group = sharedDocumentGroup(
    paths.includes(file.relativePath) ? paths : [...paths, file.relativePath],
    file.relativePath
  )
  const documents = await Promise.all(
    group.paths.map(async (relativePath) => {
      // The same check as opening it: a listed name must be one that the link can read.
      const shared = await resolveArtifactShareRequestFile(rootPath, relativePath.split('/'))
      if (shared?.relativePath !== relativePath) {
        return []
      }
      const [{ mtimeMs }, comments] = await Promise.all([
        stat(shared.absolutePath),
        // A damaged comment file is reported when its own document is opened.
        readArtifactShareComments(home, { rootPath, relativePath }).catch(() => [])
      ])
      const title = await readTitle(shared.absolutePath, mtimeMs).catch(() => null)
      return [
        {
          relativePath,
          ...(title ? { title } : {}),
          modifiedAt: Math.round(mtimeMs),
          openComments: comments.filter(({ resolvedAt }) => !resolvedAt).length
        }
      ]
    })
  )
  return {
    folder: group.folder,
    ...(tooManyDocuments ? { tooManyDocuments } : {}),
    documents: documents.flat()
  }
}
