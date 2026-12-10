import type * as RepoSlugUpstreamModule from '../../../../main/github/client/fetch/repo-slug-upstream'
import type * as GetPrForBranchModule from '../../../../main/github/client/lookup/get-pr-for-branch'
import type * as PrForBranchOutcomeModule from '../../../../main/github/client/lookup/pr-for-branch-outcome'
import type * as GetWorkItemModule from '../../../../main/github/client/fetch/get-work-item'
import type * as PullRequestPushTargetModule from '../../../../main/github/client/lookup/pull-request-push-target'
import type * as GetPrChecksModule from '../../../../main/github/client/check/get-pr-checks'
import type * as RerunPrChecksModule from '../../../../main/github/client/check/rerun-pr-checks'
import type * as GetPrCheckDetailsModule from '../../../../main/github/client/check/get-pr-check-details'
import type * as GetPrCommentsModule from '../../../../main/github/client/fetch/get-pr-comments'
import type * as ResolveReviewThreadModule from '../../../../main/github/client/update/resolve-review-thread'
import type * as PrFileViewedModule from '../../../../main/github/client/update/pr-file-viewed'
import type * as PrDetailsModule from '../../../../main/github/client/update/pr-details'
import type * as MergePrModule from '../../../../main/github/client/merge/merge-pr'
import type * as PrAutoMergeModule from '../../../../main/github/client/merge/pr-auto-merge'
import type * as PrStateModule from '../../../../main/github/client/update/pr-state'
import type * as PrReviewersModule from '../../../../main/github/client/update/pr-reviewers'
import type * as AddPrReviewCommentModule from '../../../../main/github/client/create/add-pr-review-comment'
import type * as IssuesModule from '../../../../main/github/issues/issues'
import type * as ListWorkItemsModule from '../../../../main/github/client/list/list-work-items'
import type * as CountWorkItemsModule from '../../../../main/github/client/list/count-work-items'
import type * as IssueCreateModule from '../../../../main/github/issues/issue-create'
import type * as IssueUpdateModule from '../../../../main/github/issues/issue-update'
import type * as IssueCommentModule from '../../../../main/github/issues/issue-comment'
import type * as IssueFieldOptionsModule from '../../../../main/github/issues/issue-field-options'
import type * as WorkItemDetailsModule from '../../../../main/github/work-items/work-item-details'
import type * as PullRequestFileContentsModule from '../../../../main/github/pull-requests/files/pull-request-file-contents'
import { vi, type Mock } from 'vitest'

// GitHub and hosted-review mocks shared by runtime specs through setup.spec.

type TestMock = Mock

const {
  createHostedReviewMock,
  createStackedHostedReviewMock,
  getHostedReviewCreationEligibilityMock,
  getHostedReviewForBranchMock,
  getPRForBranchMock,
  getPRForBranchOutcomeMock,
  getRepoSlugMock,
  getRepoUpstreamMock,
  getGitHubWorkItemMock,
  getPullRequestPushTargetMock,
  getGitHubWorkItemByOwnerRepoMock,
  getGitHubWorkItemDetailsMock,
  getGitHubPRFileContentsMock,
  getGitHubPRChecksMock,
  rerunGitHubPRChecksMock,
  getGitHubPRCheckDetailsMock,
  getGitHubPRCommentsMock,
  resolveGitHubReviewThreadMock,
  setGitHubPRFileViewedMock,
  updateGitHubPRTitleMock,
  updateGitHubPRDetailsMock,
  mergeGitHubPRMock,
  setGitHubPRAutoMergeMock,
  updateGitHubPRStateMock,
  requestGitHubPRReviewersMock,
  removeGitHubPRReviewersMock,
  addGitHubPRReviewCommentMock,
  addGitHubPRReviewCommentReplyMock,
  listGitHubIssuesMock,
  listGitHubWorkItemsMock,
  countGitHubWorkItemsMock,
  createGitHubIssueMock,
  updateGitHubIssueMock,
  addGitHubIssueCommentMock,
  listGitHubLabelsMock,
  listGitHubAssignableUsersMock,
  getIssueMock
} = vi.hoisted(() => {
  // Named return type: the inferred vitest mock type cannot be emitted in declarations.
  const testMock = (mock: TestMock = vi.fn()): TestMock => mock
  return {
    createHostedReviewMock: testMock(),
    createStackedHostedReviewMock: testMock(),
    getHostedReviewCreationEligibilityMock: testMock(),
    getHostedReviewForBranchMock: testMock(),
    getPRForBranchMock: testMock(vi.fn().mockResolvedValue(null)),
    getPRForBranchOutcomeMock: testMock(vi.fn().mockResolvedValue({ kind: 'no-pr', fetchedAt: 0 })),
    getRepoSlugMock: testMock(vi.fn().mockResolvedValue(null)),
    getRepoUpstreamMock: testMock(vi.fn().mockResolvedValue(null)),
    getGitHubWorkItemMock: testMock(),
    getPullRequestPushTargetMock: testMock(),
    getGitHubWorkItemByOwnerRepoMock: testMock(),
    getGitHubWorkItemDetailsMock: testMock(),
    getGitHubPRFileContentsMock: testMock(),
    getGitHubPRChecksMock: testMock(),
    rerunGitHubPRChecksMock: testMock(),
    getGitHubPRCheckDetailsMock: testMock(),
    getGitHubPRCommentsMock: testMock(),
    resolveGitHubReviewThreadMock: testMock(),
    setGitHubPRFileViewedMock: testMock(),
    updateGitHubPRTitleMock: testMock(),
    updateGitHubPRDetailsMock: testMock(),
    mergeGitHubPRMock: testMock(),
    setGitHubPRAutoMergeMock: testMock(),
    updateGitHubPRStateMock: testMock(),
    requestGitHubPRReviewersMock: testMock(),
    removeGitHubPRReviewersMock: testMock(),
    addGitHubPRReviewCommentMock: testMock(),
    addGitHubPRReviewCommentReplyMock: testMock(),
    listGitHubIssuesMock: testMock(),
    listGitHubWorkItemsMock: testMock(),
    countGitHubWorkItemsMock: testMock(),
    createGitHubIssueMock: testMock(),
    updateGitHubIssueMock: testMock(),
    addGitHubIssueCommentMock: testMock(),
    listGitHubLabelsMock: testMock(),
    listGitHubAssignableUsersMock: testMock(),
    getIssueMock: testMock()
  }
})

vi.mock('../../../../main/source-control/hosted-review-creation', () => ({
  createHostedReview: createHostedReviewMock,
  getHostedReviewCreationEligibility: getHostedReviewCreationEligibilityMock
}))

vi.mock('../../../../main/source-control/stacked-hosted-review-creation', () => ({
  createStackedHostedReview: createStackedHostedReviewMock
}))

vi.mock('../../../../main/source-control/hosted-review', () => ({
  getHostedReviewForBranch: getHostedReviewForBranchMock,
  // Handlers read through this; keep asserting on the one mock.
  readHostedReviewForBranch: vi.fn(async (input: unknown) => ({
    review: await getHostedReviewForBranchMock(input),
    readOutcome: 'cached'
  }))
}))

vi.mock('../../../../main/github/client/fetch/repo-slug-upstream', async (importOriginal) => ({
  ...(await importOriginal<typeof RepoSlugUpstreamModule>()),
  getRepoSlug: getRepoSlugMock,
  getRepoUpstream: getRepoUpstreamMock
}))

vi.mock('../../../../main/github/client/lookup/get-pr-for-branch', async (importOriginal) => ({
  ...(await importOriginal<typeof GetPrForBranchModule>()),
  getPRForBranch: getPRForBranchMock
}))

vi.mock('../../../../main/github/client/lookup/pr-for-branch-outcome', async (importOriginal) => ({
  ...(await importOriginal<typeof PrForBranchOutcomeModule>()),
  getPRForBranchOutcome: getPRForBranchOutcomeMock
}))

vi.mock('../../../../main/github/client/fetch/get-work-item', async (importOriginal) => ({
  ...(await importOriginal<typeof GetWorkItemModule>()),
  getWorkItem: getGitHubWorkItemMock,
  getWorkItemByOwnerRepo: getGitHubWorkItemByOwnerRepoMock
}))

vi.mock(
  '../../../../main/github/client/lookup/pull-request-push-target',
  async (importOriginal) => {
    return {
      ...(await importOriginal<typeof PullRequestPushTargetModule>()),
      getPullRequestPushTarget: getPullRequestPushTargetMock
    }
  }
)

vi.mock('../../../../main/github/client/check/get-pr-checks', async (importOriginal) => ({
  ...(await importOriginal<typeof GetPrChecksModule>()),
  getPRChecks: getGitHubPRChecksMock
}))

vi.mock('../../../../main/github/client/check/rerun-pr-checks', async (importOriginal) => ({
  ...(await importOriginal<typeof RerunPrChecksModule>()),
  rerunPRChecks: rerunGitHubPRChecksMock
}))

vi.mock('../../../../main/github/client/check/get-pr-check-details', async (importOriginal) => ({
  ...(await importOriginal<typeof GetPrCheckDetailsModule>()),
  getPRCheckDetails: getGitHubPRCheckDetailsMock
}))

vi.mock('../../../../main/github/client/fetch/get-pr-comments', async (importOriginal) => ({
  ...(await importOriginal<typeof GetPrCommentsModule>()),
  getPRComments: getGitHubPRCommentsMock
}))

vi.mock('../../../../main/github/client/update/resolve-review-thread', async (importOriginal) => ({
  ...(await importOriginal<typeof ResolveReviewThreadModule>()),
  resolveReviewThread: resolveGitHubReviewThreadMock
}))

vi.mock('../../../../main/github/client/update/pr-file-viewed', async (importOriginal) => ({
  ...(await importOriginal<typeof PrFileViewedModule>()),
  setPRFileViewed: setGitHubPRFileViewedMock
}))

vi.mock('../../../../main/github/client/update/pr-details', async (importOriginal) => ({
  ...(await importOriginal<typeof PrDetailsModule>()),
  updatePRTitle: updateGitHubPRTitleMock,
  updatePRDetails: updateGitHubPRDetailsMock
}))

vi.mock('../../../../main/github/client/merge/merge-pr', async (importOriginal) => ({
  ...(await importOriginal<typeof MergePrModule>()),
  mergePR: mergeGitHubPRMock
}))

vi.mock('../../../../main/github/client/merge/pr-auto-merge', async (importOriginal) => ({
  ...(await importOriginal<typeof PrAutoMergeModule>()),
  setPRAutoMerge: setGitHubPRAutoMergeMock
}))

vi.mock('../../../../main/github/client/update/pr-state', async (importOriginal) => ({
  ...(await importOriginal<typeof PrStateModule>()),
  updatePRState: updateGitHubPRStateMock
}))

vi.mock('../../../../main/github/client/update/pr-reviewers', async (importOriginal) => ({
  ...(await importOriginal<typeof PrReviewersModule>()),
  requestPRReviewers: requestGitHubPRReviewersMock,
  removePRReviewers: removeGitHubPRReviewersMock
}))

vi.mock('../../../../main/github/client/create/add-pr-review-comment', async (importOriginal) => ({
  ...(await importOriginal<typeof AddPrReviewCommentModule>()),
  addPRReviewComment: addGitHubPRReviewCommentMock,
  addPRReviewCommentReply: addGitHubPRReviewCommentReplyMock
}))

vi.mock('../../../../main/github/issues/issues', async (importOriginal) => ({
  ...(await importOriginal<typeof IssuesModule>()),
  listIssues: listGitHubIssuesMock,
  getIssue: getIssueMock
}))

vi.mock('../../../../main/github/client/list/list-work-items', async (importOriginal) => ({
  ...(await importOriginal<typeof ListWorkItemsModule>()),
  listWorkItems: listGitHubWorkItemsMock
}))

vi.mock('../../../../main/github/client/list/count-work-items', async (importOriginal) => ({
  ...(await importOriginal<typeof CountWorkItemsModule>()),
  countWorkItems: countGitHubWorkItemsMock
}))

vi.mock('../../../../main/github/issues/issue-create', async (importOriginal) => ({
  ...(await importOriginal<typeof IssueCreateModule>()),
  createIssue: createGitHubIssueMock
}))

vi.mock('../../../../main/github/issues/issue-update', async (importOriginal) => ({
  ...(await importOriginal<typeof IssueUpdateModule>()),
  updateIssue: updateGitHubIssueMock
}))

vi.mock('../../../../main/github/issues/issue-comment', async (importOriginal) => ({
  ...(await importOriginal<typeof IssueCommentModule>()),
  addIssueComment: addGitHubIssueCommentMock
}))

vi.mock('../../../../main/github/issues/issue-field-options', async (importOriginal) => ({
  ...(await importOriginal<typeof IssueFieldOptionsModule>()),
  listLabels: listGitHubLabelsMock,
  listAssignableUsers: listGitHubAssignableUsersMock
}))

vi.mock('../../../../main/github/work-items/work-item-details', async (importOriginal) => {
  return {
    ...(await importOriginal<typeof WorkItemDetailsModule>()),
    getWorkItemDetails: getGitHubWorkItemDetailsMock
  }
})

vi.mock(
  '../../../../main/github/pull-requests/files/pull-request-file-contents',
  async (importOriginal) => {
    return {
      ...(await importOriginal<typeof PullRequestFileContentsModule>()),
      getPRFileContents: getGitHubPRFileContentsMock
    }
  }
)

export {
  createHostedReviewMock,
  createStackedHostedReviewMock,
  getHostedReviewCreationEligibilityMock,
  getHostedReviewForBranchMock,
  getPRForBranchMock,
  getPRForBranchOutcomeMock,
  getRepoSlugMock,
  getRepoUpstreamMock,
  getGitHubWorkItemMock,
  getPullRequestPushTargetMock,
  getGitHubWorkItemByOwnerRepoMock,
  getGitHubWorkItemDetailsMock,
  getGitHubPRFileContentsMock,
  getGitHubPRChecksMock,
  rerunGitHubPRChecksMock,
  getGitHubPRCheckDetailsMock,
  getGitHubPRCommentsMock,
  resolveGitHubReviewThreadMock,
  setGitHubPRFileViewedMock,
  updateGitHubPRTitleMock,
  updateGitHubPRDetailsMock,
  mergeGitHubPRMock,
  setGitHubPRAutoMergeMock,
  updateGitHubPRStateMock,
  requestGitHubPRReviewersMock,
  removeGitHubPRReviewersMock,
  addGitHubPRReviewCommentMock,
  addGitHubPRReviewCommentReplyMock,
  listGitHubIssuesMock,
  listGitHubWorkItemsMock,
  countGitHubWorkItemsMock,
  createGitHubIssueMock,
  updateGitHubIssueMock,
  addGitHubIssueCommentMock,
  listGitHubLabelsMock,
  listGitHubAssignableUsersMock,
  getIssueMock
}
