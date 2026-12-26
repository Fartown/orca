import { prefixRpcMethodGroup, type LazyRpcMethodGroup } from '../runtime/rpc/lazy-rpc-method-group'

export const LAZY_FORK_RPC_METHOD_GROUPS = [
  prefixRpcMethodGroup(
    ['sessionNotes.'],
    async () => (await import('../runtime/rpc/methods/session-notes')).SESSION_NOTE_METHODS
  ),
  prefixRpcMethodGroup(['projectSessions.'], async () => {
    const [{ PROJECT_SESSION_CATALOG_METHODS }, { PROJECT_SESSION_GRANT_METHODS }] =
      await Promise.all([
        import('../cross-host-project-sessions/project-session-catalog-methods'),
        import('../cross-host-project-sessions/project-session-grant-methods')
      ])
    return [...PROJECT_SESSION_CATALOG_METHODS, ...PROJECT_SESSION_GRANT_METHODS]
  }),
  prefixRpcMethodGroup(
    ['workspaceMentions.'],
    async () =>
      (await import('../workspace-session-mentions/workspace-mention-methods'))
        .WORKSPACE_MENTION_METHODS,
    { streamingNames: ['workspaceMentions.openView'] }
  ),
  prefixRpcMethodGroup(
    ['sessionStatusBotWake.'],
    async () =>
      (await import('../session-status-bot-wake/bot-wake-settings-methods'))
        .SESSION_STATUS_BOT_WAKE_METHODS
  ),
  prefixRpcMethodGroup(
    ['goals.'],
    async () => (await import('../runtime/rpc/methods/goals')).GOAL_METHODS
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
    ['markdownEmbed.'],
    async () => (await import('../markdown-embed-blocks/page-file-methods')).PAGE_FILE_METHODS
  ),
  prefixRpcMethodGroup(
    [],
    async () =>
      (await import('../remote-host-path-grant/host-path-grant-rpc-methods'))
        .HOST_PATH_GRANT_METHODS,
    { exactNames: ['files.grantHostPath'] }
  ),
  prefixRpcMethodGroup(
    [],
    async () =>
      (await import('../nested-repo-source-control/nested-repo-source-control-methods'))
        .NESTED_REPO_SOURCE_CONTROL_METHODS,
    {
      exactNames: [
        'nestedRepos.workspaceStatus',
        'nestedRepos.repoFileDiff',
        'nestedRepos.repoBranchCompare',
        'nestedRepos.repoBranchFileDiff'
      ]
    }
  )
] as const satisfies readonly LazyRpcMethodGroup[]
