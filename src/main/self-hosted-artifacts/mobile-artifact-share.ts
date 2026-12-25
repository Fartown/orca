import { realpath } from 'node:fs/promises'
import { dirname } from 'node:path'
import { parseAgentSessionAttachmentStorePath } from '../native-chat/agent-session-attachments/agent-session-attachment-references'
import { getAgentSessionAttachmentStore } from '../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { requireInstalledStructuredHost } from '../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-gate'
import { relativePathInsideRoot } from '../../shared/file-access/cross-platform-path'
import type { RpcContext } from '../runtime/rpc/core'
import {
  requireLocalRuntimeFileRoute,
  requireRuntimeReadFileProvider,
  resolveFileExplorerPath
} from '../runtime/files/file-target'
import type {
  ArtifactShareLookupResult,
  ArtifactShareOwnerFileRequest
} from '../../shared/self-hosted-artifacts/artifact-share-contract'
import type {
  MobileArtifactShareRequest,
  MobileArtifactShareResult
} from '../../shared/self-hosted-artifacts/mobile-artifact-share'
import {
  ARTIFACT_SHARE_ERROR_CODES,
  ArtifactShareError
} from '../../shared/self-hosted-artifacts/artifact-share-errors'
import { requireArtifactShareRuntime } from './artifact-share-runtime-registry'

async function resolveAttachment(
  context: RpcContext,
  worktree: string,
  path: string
): Promise<ArtifactShareOwnerFileRequest> {
  requireLocalRuntimeFileRoute(await context.runtime.resolveRuntimeFileTarget(worktree))
  await requireInstalledStructuredHost(context)
  const store = getAgentSessionAttachmentStore()
  const upload = store && parseAgentSessionAttachmentStorePath(store.rootDir, path)
  if (!store || !upload) {
    throw new ArtifactShareError(
      ARTIFACT_SHARE_ERROR_CODES.pathDenied,
      'Not a committed chat attachment.'
    )
  }
  await store.readTextChunk({ path, offset: 0, length: 1 })
  const [root, sourcePath] = await Promise.all([realpath(store.rootDir), realpath(path)])
  // A link within the store must not move the share to a different upload or the store root.
  const actual = parseAgentSessionAttachmentStorePath(root, sourcePath)
  if (actual?.uploadId !== upload.uploadId || actual.name !== upload.name) {
    throw new ArtifactShareError(
      ARTIFACT_SHARE_ERROR_CODES.pathDenied,
      'Attachment location changed.'
    )
  }
  return { workspaceRoot: dirname(sourcePath), sourcePath }
}

async function resolveDocument(
  params: MobileArtifactShareRequest,
  context: RpcContext
): Promise<ArtifactShareOwnerFileRequest> {
  const { runtime, clientId, callerScope } = context
  if (callerScope?.kind !== 'mobile' || !clientId) {
    throw new ArtifactShareError(
      ARTIFACT_SHARE_ERROR_CODES.pathDenied,
      'A paired phone is required.'
    )
  }
  if ('chatAttachmentPath' in params) {
    return resolveAttachment(context, params.worktree, params.chatAttachmentPath)
  }
  if ('grantId' in params) {
    await runtime.statTerminalArtifact(
      params.worktree,
      params.grantId,
      params.absolutePath,
      clientId
    )
    return { sourcePath: params.absolutePath }
  }
  const target = await resolveFileExplorerPath(runtime, params.worktree, params.relativePath)
  await requireRuntimeReadFileProvider(target, runtime, { allowProjectFolderLinks: true }).stat(
    target.path
  )
  // The phone reads paths from the task folder. Share only the member holding this file.
  let workspaceRoot = target.worktree.path
  for (const { checkoutPath } of target.worktree.taskFolderMembers ?? []) {
    if (
      relativePathInsideRoot(workspaceRoot, checkoutPath) &&
      relativePathInsideRoot(checkoutPath, target.path)
    ) {
      workspaceRoot = checkoutPath
    }
  }
  return { workspaceRoot, sourcePath: target.path }
}

function mobileResult({
  host,
  service,
  file
}: ArtifactShareLookupResult): MobileArtifactShareResult {
  return {
    hostLabel: host.label,
    service: service.state,
    rootPath: file.rootPath,
    workspaceLabel: file.workspaceLabel,
    token: file.workspace?.token ?? null,
    url: file.url
  }
}

export async function mobileArtifactShare(
  params: MobileArtifactShareRequest,
  context: RpcContext
): Promise<MobileArtifactShareResult> {
  const target = await resolveDocument(params, context)
  const { owner } = requireArtifactShareRuntime()
  if (params.action === 'share') {
    return mobileResult(await owner.share(target, params.rootPath))
  }
  const current = await owner.lookup(target)
  if (params.action === 'lookup') {
    return mobileResult(current)
  }
  if (current.file.workspace?.token !== params.token) {
    throw new ArtifactShareError(
      ARTIFACT_SHARE_ERROR_CODES.notFound,
      'The file no longer belongs to this share.'
    )
  }
  await owner.stopWorkspace(params.token)
  return mobileResult(await owner.lookup(target))
}
