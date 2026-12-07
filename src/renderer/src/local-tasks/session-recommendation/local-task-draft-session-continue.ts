import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { buildAiVaultResumeStartupForWorktree } from '@/lib/agent-session/resume/history/ai-vault-resume-command'
import { launchAiVaultSessionAndReveal } from '@/lib/agent-session/resume/history/launch-ai-vault-session-and-reveal'
import { useAppStore } from '@/store'
import { isAiVaultAgent } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { normalizeExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { LocalTaskRecommendation } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'

/** The Codex home a session file sits in: the folder above its `sessions` directory. */
function codexHomeOf(transcriptPath: string | null | undefined): string | null {
  const at = transcriptPath ? transcriptPath.search(/[\\/](?:archived_)?sessions[\\/]/) : -1
  return transcriptPath && at > 0 ? transcriptPath.slice(0, at) : null
}

/** Why an ended session's draft cannot be taken up from this window; null when it can. */
export function localTaskDraftContinueBlock(row: LocalTaskRecommendation): string | null {
  if (row.session.surface !== 'terminal' || !row.providerSessionId || !isAiVaultAgent(row.agent)) {
    return translate(
      'localTasks.drafts.continueUnsupported',
      'This session cannot be resumed; start a new one in its workspace.'
    )
  }
  const hostId = normalizeExecutionHostId(row.session.hostId) ?? undefined
  return useAppStore.getState().getKnownWorktreeById(row.session.worktreeId, hostId)
    ? null
    : translate('localTasks.drafts.continueNoWorkspace', 'Its workspace is no longer here.')
}

/**
 * Resumes the agent session behind an ended draft in a new terminal of its workspace, on the host
 * that ran it. The host puts the draft back on the new pane once the agent reports there.
 */
export async function continueLocalTaskDraftSession(
  row: LocalTaskRecommendation
): Promise<boolean> {
  const blocked = localTaskDraftContinueBlock(row)
  const { agent, providerSessionId } = row
  if (blocked || !isAiVaultAgent(agent) || !providerSessionId) {
    toast.error(blocked ?? '')
    return false
  }
  const state = useAppStore.getState()
  const worktreeId = row.session.worktreeId
  try {
    const startup = buildAiVaultResumeStartupForWorktree({
      state,
      worktreeId,
      session: {
        agent,
        sessionId: providerSessionId,
        cwd: row.cwd ?? null,
        codexHome: agent === 'codex' ? codexHomeOf(row.transcriptPath) : null,
        executionHostId: normalizeExecutionHostId(row.session.hostId) ?? undefined,
        ...(row.transcriptPath ? { filePath: row.transcriptPath } : {})
      },
      commandOverride: state.settings?.agentCmdOverrides?.[agent]
    })
    await launchAiVaultSessionAndReveal({ agent, worktreeId, ...startup })
    return true
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error))
    return false
  }
}
