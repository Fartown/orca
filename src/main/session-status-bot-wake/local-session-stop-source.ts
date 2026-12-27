// Sessions this computer's own agent hooks report: local panes, chats, and panes whose status an
// SSH relay pushes here. Nothing is read from a host; a pane's SSH connection is checked against
// the connection manager's own state before its stay is told.
import { hostname } from 'node:os'
import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import { structuredAgentSessionIdFromTabId } from '../../shared/agent-session/view/structured-agent-session-tab-id'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type {
  SessionStop,
  SessionStopRowFacts
} from '../../shared/session-status-bot-wake/session-stop-notice-rules'
import type { SessionStopNotice } from '../../shared/session-status-bot-wake/session-stop-notice-text'
import { sessionStopQuestion } from '../../shared/session-status-bot-wake/session-stop-question'
import { parsePaneKey } from '../../shared/workspace-layout/stable-pane-id'
import { activityMarkRegistryForStore } from '../runtime/client/activity-marks/activity-mark-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { isHostListAgentPane } from '../runtime/terminal/records/pty-audience'
import { remoteSessionHosts } from './remote-session-hosts'
import { isSessionStopExcluded, type SessionStopPlace } from './session-stop-exclusions'
import type { SessionStopReading, SessionStopSourceSink } from './session-stop-watch'

const PLACES_MAX = 5000

export type LocalSessionStopSource = {
  read: (stop: SessionStop) => Promise<SessionStopReading<SessionStopNotice> | null>
  stop: () => void
}

/** The conversation in a pane: the one its hooks name, else the chat its tab is. */
function localOrcaSessionId(paneKey: string, row: AgentStatusIpcPayload): string | null {
  const tabId = row.tabId ?? parsePaneKey(paneKey)?.tabId
  return row.orcaSessionId ?? (tabId ? structuredAgentSessionIdFromTabId(tabId) : null)
}

function describeLocalStop(
  runtime: OrcaRuntimeService,
  stop: SessionStop,
  place: SessionStopPlace,
  row: AgentStatusIpcPayload
): SessionStopNotice {
  const tabId = row.tabId ?? parsePaneKey(stop.paneKey)?.tabId
  const sessionName = runtime.orchestrationSenderNames.agentRowNamer()({
    paneKey: stop.paneKey,
    tabId,
    worktreeId: place.worktreeId,
    ptyId: undefined,
    agentType: row.agentType ?? null,
    providerSessionId: row.providerSession?.id,
    connectionId: row.connectionId
  })
  const sshTarget = row.connectionId
    ? runtime
        .requireStore()
        .getSshTargets?.()
        .find((target) => target.id === row.connectionId)
    : undefined
  const label = runtime.parts.sessions.getWorkspaceLabel(
    place.worktreeId,
    place.sshHostId ?? LOCAL_EXECUTION_HOST_ID
  )
  return {
    ...stop,
    host: place.sshHostId ? (sshTarget?.label ?? place.sshHostId) : hostname(),
    environmentId: null,
    project: label?.repo ?? null,
    workspace: label?.workspace ?? place.worktreeId,
    sessionName: sessionName ?? row.agentType ?? 'agent',
    orcaSessionId: localOrcaSessionId(stop.paneKey, row),
    lastPrompt: row.prompt,
    lastReply: row.lastAssistantMessage ?? '',
    question: stop.kind === 'needs-input' ? sessionStopQuestion(row) : ''
  }
}

/** Unknown is not connected: without the connection manager's verdict the stay is not told. */
async function sshConnected(connectionId: string): Promise<boolean> {
  try {
    const listing = await remoteSessionHosts()?.list()
    return listing?.sshConnectionStates.get(connectionId)?.status === 'connected'
  } catch {
    return false
  }
}

export function startLocalSessionStopSource(
  runtime: OrcaRuntimeService,
  watch: SessionStopSourceSink
): LocalSessionStopSource {
  const places = new Map<string, SessionStopPlace>()
  const marks = activityMarkRegistryForStore(runtime.requireStore())
  const excluded = (paneKey: string, place: SessionStopPlace): boolean =>
    isSessionStopExcluded(
      {
        isHostListPane: (pane, at) => isHostListAgentPane(pane, at.worktreeId),
        readBotWorkspacePlace: (worktreeId, hostId) =>
          runtime.readBotWorkspacePlace(worktreeId, hostId),
        readOrchestration: (pane) => runtime.getAgentStatusOrchestrationContextForPaneKey(pane),
        isWorkspaceMuted: (worktreeId) => runtime.isWorkspaceNotificationMuted(worktreeId)
      },
      paneKey,
      place
    )

  const unsubscribe = runtime.agentTransitions.subscribeHostLists((change) => {
    const { paneKey } = change
    const waiting = watch.pendingKeys((key) => key === paneKey).length > 0
    // Most observations concern no waiting stay: read the row only when one could start or restart.
    // A move back to work is read too: an item following the session may still say it is awaited.
    const relevant =
      (change.kind === 'moved' && (change.transition !== null || change.to === 'working')) ||
      (change.kind === 'observed' && waiting) ||
      change.kind === 'seeded'
    if (change.kind === 'moved' || change.kind === 'seeded') {
      places.set(paneKey, change.workspace)
    }
    const place = places.get(paneKey)
    const row = relevant && place ? runtime.agentTransitions.latestRow(paneKey) : null
    const facts: SessionStopRowFacts | null =
      row && place
        ? {
            stateStartedAt: row.stateStartedAt,
            excluded: excluded(paneKey, place),
            orcaSessionId: localOrcaSessionId(paneKey, row)
          }
        : null
    watch.observe(change, facts)
    if (
      change.kind === 'seeded' &&
      facts &&
      (change.phase === 'working' || change.phase === 'done' || change.phase === 'needs-you')
    ) {
      watch.baseline({ paneKey, phase: change.phase, row: facts })
    }
    // A held notice, and a resume being read, need the pane's place until it leaves its workspace.
    const stoppedNow =
      change.kind === 'moved' &&
      (change.transition === 'needs-input' ||
        change.transition === 'turn-finished' ||
        change.transition === 'errored')
    if (change.kind === 'moved' && !stoppedNow && change.to !== 'working') {
      places.delete(paneKey)
    } else if (places.size > PLACES_MAX) {
      const oldest = places.keys().next().value
      if (oldest !== undefined) {
        places.delete(oldest)
      }
    }
  })

  return {
    read: async (stop) => {
      const place = places.get(stop.paneKey)
      const row = runtime.agentTransitions.latestRow(stop.paneKey)
      if (!place || !row) {
        return null
      }
      if (row.connectionId && !(await sshConnected(row.connectionId))) {
        return null
      }
      return {
        facts: {
          stateStartedAt: row.stateStartedAt,
          phase: runtime.agentTransitions.phaseOf(stop.paneKey),
          acknowledgedAt: marks?.marks().acknowledgedAgentsByPaneKey[stop.paneKey],
          excluded: excluded(stop.paneKey, place)
        },
        notice: describeLocalStop(runtime, stop, place, row)
      }
    },
    stop: () => {
      unsubscribe()
      places.clear()
    }
  }
}
