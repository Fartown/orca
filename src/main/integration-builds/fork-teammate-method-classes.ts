import upstreamClasses from '../runtime/rpc/callers/teammate-method-classes.json'

// Fork features' RPC methods: each declares share 'not-shared', so the workspace tier refuses them too.
const FORK_REFUSED_METHODS = [
  // goals
  'goals.adoptLegacy',
  'goals.amend',
  'goals.archive',
  'goals.cancelAcceptanceDraft',
  'goals.control',
  'goals.create',
  'goals.deleteEditorDraft',
  'goals.draftAcceptance',
  'goals.get',
  'goals.getAcceptanceDraft',
  'goals.getEditorDraft',
  'goals.list',
  'goals.listEditorDrafts',
  'goals.operation',
  'goals.rebind',
  'goals.saveEditorDraft',
  'goals.status',
  'goals.versions',
  // mobile-file-attachment-upload
  'fileAttachment.abortUpload',
  'fileAttachment.appendUploadChunk',
  'fileAttachment.commitUpload',
  'fileAttachment.startUpload',
  // multihost-skills
  'skills.workbenchRead',
  'skills.workbenchWrite',
  // remote-host-path-open
  'files.grantHostPath',
  // self-hosted-artifacts
  'artifactShare.comments',
  'artifactShare.configureLocal',
  'artifactShare.deleteComments',
  'artifactShare.hostStatus',
  'artifactShare.list',
  'artifactShare.lookup',
  'artifactShare.mobileFile',
  'artifactShare.share',
  'artifactShare.stopWorkspace',
  // workspace-session-mentions
  'workspaceMentions.closeView',
  'workspaceMentions.history',
  'workspaceMentions.list',
  'workspaceMentions.openView',
  'workspaceMentions.submit',
  // nested-repo-source-control
  'nestedRepos.repoBranchCompare',
  'nestedRepos.repoBranchFileDiff',
  'nestedRepos.repoFileDiff',
  'nestedRepos.workspaceStatus',
  // markdown-embed-blocks
  'markdownEmbed.pageBody',
  'markdownEmbed.pageFile',
  'markdownEmbed.pageModules',
  'markdownEmbed.pageSend'
]

/** Upstream's teammate method table as is, with the fork's methods appended to `refused`. */
export const FORK_TEAMMATE_METHOD_CLASSES = {
  ...upstreamClasses,
  refused: [...upstreamClasses.refused, ...FORK_REFUSED_METHODS]
}
