import {
  isAiVaultAgent,
  type AiVaultSession
} from '../../../../src/shared/ai-vault/contracts/ai-vault-types'
import { getAiVaultResumeWorkspaceTargetStatus } from '../../../../src/shared/ai-vault/resume/ai-vault-resume-target'
import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId
} from '../../../../src/shared/execution-host/execution-host'
import {
  codexHomeOf,
  isLocalTaskDraftSessionResumable
} from '../../../../src/shared/local-tasks/session-recommendation/local-task-pending-drafts'
import type { LocalTaskRecommendation } from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { terminalTabPaneKey } from '../../../../src/shared/remote-runtime/session-graph/session-tab-pane-key'
import {
  buildMobileAiVaultResumeLaunch,
  readMobileAiVaultResumeHost,
  readMobileRuntimeTerminalWindowsShell,
  resolveMobileAiVaultResumePlatform,
  resumeAiVaultSessionInTerminal
} from '../../agent-history/ai-vault-resume-launch'
import {
  aiVaultResumeRefusalText,
  prepareMobileAiVaultSessionResume
} from '../../agent-history/ai-vault-resume-preparation'
import { agentHistoryHostStatusRead } from '../../agent-history/mobile-agent-history-operations'
import { loadMobileResumeMetadata } from '../../agent-history/mobile-agent-history-resume-metadata'
import { hostViewModeForNewAgentTab } from '../../storage/session-view-preferences'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { interpretOrThrowRefusalMessage } from '../../transport/rpc/rpc-refusal-message'
import { localTaskRouteExecutionHost, type LocalTaskSite } from '../local-task-endpoint'
import { localTaskWorkspaceHref } from '../local-task-work-navigation'
import type { LocalTaskPendingDraftsCopy } from './local-task-pending-drafts-copy'

type Site = Pick<LocalTaskSite, 'hostId' | 'endpoint'>

/** Why an ended session's draft cannot be taken up from the phone; null when it can be tried. */
export function mobileLocalTaskDraftContinueBlock(
  row: LocalTaskRecommendation,
  site: Site,
  copy: LocalTaskPendingDraftsCopy
): string | null {
  if (!isLocalTaskDraftSessionResumable(row)) {
    return copy.continueUnsupported
  }
  // Why: the phone's history resume has no route into a workspace another runtime owns.
  return localTaskRouteExecutionHost(site.endpoint, row.session.hostId) === undefined
    ? null
    : copy.continueOnServer
}

/** The draft's session as history lists one; only what a resume reads carries meaning. */
function resumeSessionOf(
  row: LocalTaskRecommendation,
  agent: AiVaultSession['agent'],
  sessionId: string
): AiVaultSession {
  const at = new Date(row.updatedAt).toISOString()
  return {
    id: row.id,
    executionHostId: normalizeExecutionHostId(row.session.hostId) ?? LOCAL_EXECUTION_HOST_ID,
    agent,
    sessionId,
    title: row.title ?? '',
    cwd: row.cwd ?? null,
    branch: row.branch ?? null,
    model: null,
    filePath: row.transcriptPath ?? '',
    codexHome: agent === 'codex' ? codexHomeOf(row.transcriptPath) : null,
    createdAt: null,
    updatedAt: at,
    modifiedAt: at,
    messageCount: 0,
    totalTokens: 0,
    previewMessages: [],
    queuedMessageCount: 0,
    subagentTranscriptCount: 0,
    // Why empty: the command is built for the workspace's shell here, as the desktop does.
    resumeCommand: '',
    subagent: null
  }
}

/**
 * Resumes the agent session behind an ended draft in a new terminal of its workspace, on the host
 * that ran it, and answers the route to that terminal. The host puts the draft back on the new pane
 * once the agent reports there.
 */
export async function continueMobileLocalTaskDraft(args: {
  client: RpcClient
  site: Site
  row: LocalTaskRecommendation
  clientMutationId: string
  copy: LocalTaskPendingDraftsCopy
}): Promise<{ href: string } | { message: string }> {
  const { client, site, row, copy } = args
  const { agent, providerSessionId } = row
  const blocked = mobileLocalTaskDraftContinueBlock(row, site, copy)
  if (blocked || !isAiVaultAgent(agent) || !providerSessionId) {
    return { message: blocked ?? copy.continueUnsupported }
  }
  const worktreeId = row.session.worktreeId
  try {
    const statusReply = await agentHistoryHostStatusRead.request(client)
    const hostStatus = interpretOrThrowRefusalMessage(
      () => agentHistoryHostStatusRead.interpret(statusReply),
      copy.continueFailed
    )
    const resumeHost = readMobileAiVaultResumeHost(hostStatus)
    const { settings, worktrees, ...catalog } = await loadMobileResumeMetadata(client)
    const worktree = worktrees?.find((entry) => entry.worktreeId === worktreeId)
    // A host that lists its workspaces and not this one has deleted it.
    if (worktrees && !worktree) {
      return { message: copy.continueNoWorkspace }
    }
    const targetStatus = getAiVaultResumeWorkspaceTargetStatus(
      { ...catalog, findWorktree: () => worktree },
      worktreeId
    )
    if (targetStatus !== 'local' && targetStatus !== 'ssh') {
      return { message: copy.continueOnServer }
    }
    const platform = resolveMobileAiVaultResumePlatform(
      targetStatus,
      resumeHost.platform,
      worktree?.path,
      worktree?.terminalPlatform
    )
    if (!platform) {
      return { message: copy.unknownHostPlatform }
    }
    const session = resumeSessionOf(row, agent, providerSessionId)
    // Why skipped without a transcript: the host's precheck refuses a request that names no file.
    // Creating the terminal still refuses a conversation a chat holds.
    const prepared = session.filePath
      ? await prepareMobileAiVaultSessionResume(client, session)
      : session
    const launch = buildMobileAiVaultResumeLaunch({
      session: prepared.filePath ? prepared : { ...prepared, filePath: undefined },
      workspacePlatform: platform,
      hostTerminalWindowsShell: readMobileRuntimeTerminalWindowsShell(hostStatus),
      settings
    })
    const resumed = await resumeAiVaultSessionInTerminal(client, worktreeId, {
      ...launch,
      hostCapabilities: resumeHost.capabilities,
      clientMutationId: args.clientMutationId,
      viewMode: await hostViewModeForNewAgentTab(launch.launchAgent)
    })
    const href = localTaskWorkspaceHref({
      hostId: site.hostId,
      endpoint: site.endpoint,
      link: {
        kind: 'git-worktree',
        worktreeId,
        folderWorkspaceId: null,
        hostId: row.session.hostId
      },
      paneKey: terminalTabPaneKey(resumed)
    })
    return href ? { href } : { message: copy.continueFailed }
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    return { message: aiVaultResumeRefusalText(message, agent) ?? (message || copy.continueFailed) }
  }
}
