import { prefixRpcMethodGroup, type LazyRpcMethodGroup } from '../runtime/rpc/lazy-rpc-method-group'

export const LAZY_FORK_RPC_METHOD_GROUPS: readonly LazyRpcMethodGroup[] = [
  prefixRpcMethodGroup(
    ['workspaceMentions.'],
    async () =>
      (await import('../workspace-session-mentions/workspace-mention-methods'))
        .WORKSPACE_MENTION_METHODS,
    { streamingNames: ['workspaceMentions.openView'] }
  ),
  prefixRpcMethodGroup(
    ['goals.'],
    async () => (await import('../runtime/rpc/methods/goals')).GOAL_METHODS
  ),
  prefixRpcMethodGroup(
    ['localTasks.'],
    async () => (await import('../runtime/rpc/methods/local-tasks')).LOCAL_TASK_METHODS,
    { streamingNames: ['localTasks.subscribeChanges'] }
  ),
  prefixRpcMethodGroup(
    ['artifactShare.'],
    async () => (await import('../runtime/rpc/methods/artifact-share')).ARTIFACT_SHARE_METHODS
  ),
  prefixRpcMethodGroup(
    ['fileAttachment.'],
    async () =>
      (await import('../runtime/rpc/methods/file-attachment-upload')).FILE_ATTACHMENT_UPLOAD_METHODS
  ),
  prefixRpcMethodGroup(
    [],
    async () =>
      (await import('../remote-host-path-grant/host-path-grant-rpc-methods'))
        .HOST_PATH_GRANT_METHODS,
    { exactNames: ['files.grantHostPath'] }
  )
]
