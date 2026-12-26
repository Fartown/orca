import type { AgentStatusOrchestrationContext } from '../../shared/agent-status/contracts/agent-status-types'
import type { BotWorkspacePlace } from '../../shared/bots/work/bot-spawned-agent-mute'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../shared/execution-host/execution-host'
import { reportsToCoordinator } from '../../shared/orchestration/workers/dispatched-worker-attention'

export type SessionStopPlace = { worktreeId: string; sshHostId: ExecutionHostId | null }

export type SessionStopExclusionDeps = {
  isHostListPane: (paneKey: string, place: SessionStopPlace) => boolean
  readBotWorkspacePlace: (worktreeId: string, hostId: ExecutionHostId) => BotWorkspacePlace
  readOrchestration: (paneKey: string) => AgentStatusOrchestrationContext | undefined
  isWorkspaceMuted: (worktreeId: string) => boolean
}

/** Only a session the owner opened themselves is news for their bot: not a teammate's pane, a bot's
 *  own chat or anything under a bot's home, a worker that reports to a coordinator, or a muted workspace. */
export function isSessionStopExcluded(
  deps: SessionStopExclusionDeps,
  paneKey: string,
  place: SessionStopPlace
): boolean {
  return (
    !deps.isHostListPane(paneKey, place) ||
    deps.readBotWorkspacePlace(place.worktreeId, place.sshHostId ?? LOCAL_EXECUTION_HOST_ID) !==
      null ||
    reportsToCoordinator(deps.readOrchestration(paneKey)) ||
    deps.isWorkspaceMuted(place.worktreeId)
  )
}
