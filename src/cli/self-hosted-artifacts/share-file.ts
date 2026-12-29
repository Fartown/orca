import type {
  ArtifactShareLookupResult,
  ArtifactShareShareResult
} from '#shared/self-hosted-artifacts/artifact-share-contract'
import { ARTIFACT_SHARE_ERROR_CODES } from '#shared/self-hosted-artifacts/artifact-share-errors'
import type { RuntimeRpcSuccess } from '#shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import type { ArtifactShareCliFileTarget } from './artifact-share-cli-target'

type ShareNotices = { notice?: string; warnings?: string[] }

function shareNotices({ file, tooManyDocuments }: ArtifactShareShareResult): ShareNotices {
  const isInSubfolder = file.relativePath.includes('/')
  return {
    notice: `Anyone with this link can open the files in ${file.rootPath}, not only this one. Say so when you pass it on.`,
    ...(tooManyDocuments && {
      warnings: [
        [
          `${file.rootPath} has too many Markdown documents to list, so the page lists only the ones in the same folder as this file.`,
          'If this file is a copy, share the original instead.',
          ...(isInSubfolder
            ? [
                'Otherwise share it again with --folder: that link opens only the folder of this file and lists all of it.'
              ]
            : [])
        ].join(' ')
      ]
    })
  }
}

/** An Orca that does not know `--folder` would share the whole workspace, so ask what it opens first. */
async function confirmFolder(
  ctx: HandlerContext,
  target: ArtifactShareCliFileTarget
): Promise<Record<string, unknown>> {
  const { workspaceRoot: _, ...file } = target
  const request = { ...file, folderOnly: true }
  const { result } = await ctx.client.call<ArtifactShareLookupResult>(
    'artifactShare.lookup',
    request
  )
  if (result.file.relativePath.includes('/')) {
    throw new RuntimeClientError(
      ARTIFACT_SHARE_ERROR_CODES.hostOutdated,
      'The Orca that is running cannot share only a folder. Nothing was shared; update or restart it first.'
    )
  }
  return { ...request, confirmedRootPath: result.file.rootPath }
}

export async function shareFile(
  ctx: HandlerContext,
  target: ArtifactShareCliFileTarget
): Promise<RuntimeRpcSuccess<ArtifactShareShareResult & ShareNotices>> {
  const request = ctx.flags.get('folder') === true ? await confirmFolder(ctx, target) : target
  const response = await ctx.client.call<ArtifactShareShareResult>('artifactShare.share', {
    ...request,
    checkDocuments: true
  })
  // First, as agents often read only the start of --json.
  return { ...response, result: { ...shareNotices(response.result), ...response.result } }
}

export function formatSharedFile({
  file,
  notice,
  warnings = []
}: ArtifactShareShareResult & ShareNotices): string {
  return [file.url ?? '', notice, ...warnings.map((warning) => `Warning: ${warning}`)].join('\n')
}
