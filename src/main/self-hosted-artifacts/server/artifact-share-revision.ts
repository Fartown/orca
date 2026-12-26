import { stat } from 'node:fs/promises'
import type { ArtifactShareRevision } from '../../../shared/self-hosted-artifacts/artifact-share-documents-contract'
import { commentFilePath } from '../store/artifact-share-comment-file'
import { readArtifactShareWorkspaces } from '../store/artifact-share-records'
import { resolveArtifactShareRequestFile } from './artifact-share-request-path'

const changedAt = (path: string): Promise<number> =>
  stat(path).then(
    ({ mtimeMs }) => mtimeMs,
    () => 0
  )

/** When a shared document and its comments last changed: two looks at files, for a page that asks often. */
export async function readSharedRevision(
  home: string,
  request: { token: string; segments: readonly string[] }
): Promise<ArtifactShareRevision | null> {
  const workspace = readArtifactShareWorkspaces(home).find(({ token }) => token === request.token)
  const file =
    workspace && (await resolveArtifactShareRequestFile(workspace.rootPath, request.segments))
  if (!workspace || !file) {
    return null
  }
  const { rootPath } = workspace
  const [document, comments] = await Promise.all([
    changedAt(file.absolutePath),
    changedAt(commentFilePath(home, { rootPath, relativePath: file.relativePath }))
  ])
  return { document, comments }
}
