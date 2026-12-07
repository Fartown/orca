// One per runtime: keeps that runtime's settings, and while they name a bot, watches its own
// sessions and mails that bot's Home Chat. Off or without a bot, nothing is subscribed or timed.
import { hostname } from 'node:os'
import type { AgentMessageSource } from '../../shared/agent-session/journal/agent-session-message-source'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../../shared/agent-session/identity/orca-session-address'
import { structuredAgentSessionIdFromTabId } from '../../shared/agent-session/view/structured-agent-session-tab-id'
import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import {
  quietHoursRemainingMs,
  type SessionStatusBotWakeSetInput,
  type SessionStatusBotWakeSettings,
  type SessionStatusBotWakeView
} from '../../shared/session-status-bot-wake/bot-wake-settings'
import type { SessionStop } from '../../shared/session-status-bot-wake/session-stop-notice-rules'
import {
  SESSION_STOP_NOTICE_LISTED_MAX,
  sessionStopNoticeText,
  type SessionStopNotice
} from '../../shared/session-status-bot-wake/session-stop-notice-text'
import { parsePaneKey } from '../../shared/workspace-layout/stable-pane-id'
import { runtimeBotChats } from '../bots/bot-chat-session'
import { activityMarkRegistryForStore } from '../runtime/client/activity-marks/activity-mark-registry'
import { unrefTimer } from '../runtime/construction/orca-runtime-terminal-worker-restart-resume'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/rpc-argument-errors'
import { isHostListAgentPane } from '../runtime/terminal/records/pty-audience'
import { BotWakeDelivery } from './bot-wake-delivery'
import { BotWakeSettingsStore } from './bot-wake-settings-store'
import { isSessionStopExcluded, type SessionStopPlace } from './session-stop-exclusions'
import { startSessionStopWatch } from './session-stop-watch'

export type BotWakeController = {
  view: () => Promise<SessionStatusBotWakeView>
  update: (input: SessionStatusBotWakeSetInput) => Promise<SessionStatusBotWakeView>
}

function localQuietRemainingMs(settings: SessionStatusBotWakeSettings, now: number): number {
  const date = new Date(now)
  return quietHoursRemainingMs(
    settings.quietHours,
    date.getHours() * 60 + date.getMinutes(),
    date.getSeconds() * 1000 + date.getMilliseconds()
  )
}

function noticeSender(notices: readonly SessionStopNotice[]): AgentMessageSource {
  return {
    kind: 'agent',
    senders: notices.slice(0, SESSION_STOP_NOTICE_LISTED_MAX).flatMap((notice) =>
      notice.orcaSessionId && isOrcaSessionId(notice.orcaSessionId)
        ? [
            {
              party: {
                address: formatOrcaSessionAddress(notice.orcaSessionId),
                terminalHandle: null,
                orcaSessionId: notice.orcaSessionId
              },
              name: notice.sessionName
            }
          ]
        : []
    ),
    orchestration: null
  }
}

function describeStop(
  runtime: OrcaRuntimeService,
  stop: SessionStop,
  place: SessionStopPlace,
  row: AgentStatusIpcPayload
): SessionStopNotice {
  const tabId = row.tabId ?? parsePaneKey(stop.paneKey)?.tabId
  const chatSessionId = tabId ? structuredAgentSessionIdFromTabId(tabId) : null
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
  return {
    ...stop,
    host: place.sshHostId ? (sshTarget?.label ?? place.sshHostId) : hostname(),
    workspace:
      runtime.getWorkspaceLabel(place.worktreeId, place.sshHostId ?? LOCAL_EXECUTION_HOST_ID)
        ?.workspace ?? place.worktreeId,
    sessionName: sessionName ?? row.agentType ?? 'agent',
    orcaSessionId: row.orcaSessionId ?? chatSessionId,
    lastPrompt: row.prompt,
    lastReply: row.lastAssistantMessage ?? ''
  }
}

function startWatching(
  runtime: OrcaRuntimeService,
  settings: SessionStatusBotWakeSettings,
  botId: string
): () => void {
  const chats = runtimeBotChats(runtime)
  const delivery = new BotWakeDelivery<SessionStopNotice>({
    now: Date.now,
    setTimer: unrefTimer,
    quietRemainingMs: (now) => localQuietRemainingMs(settings, now),
    send: (to, notices) => {
      // A bot that is gone or refuses the turn loses this message; nothing retries.
      chats
        .sendToChat(to, 'owner', sessionStopNoticeText(notices), noticeSender(notices))
        .catch((error: unknown) =>
          console.warn('[session-status-bot-wake] the bot was not told', error)
        )
    }
  })
  const marks = activityMarkRegistryForStore(runtime.requireStore())
  const stopWatch = startSessionStopWatch({
    subscribe: (listener) => runtime.agentTransitions.subscribeHostLists(listener),
    readRow: (paneKey) => runtime.agentTransitions.latestRow(paneKey),
    phaseOf: (paneKey) => runtime.agentTransitions.phaseOf(paneKey),
    isExcluded: (paneKey, place) =>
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
      ),
    acknowledgedAt: (paneKey) => marks?.marks().acknowledgedAgentsByPaneKey[paneKey],
    setTimer: unrefTimer,
    settings,
    matured: (stop, place, row) => {
      try {
        delivery.add(botId, describeStop(runtime, stop, place, row))
      } catch (error) {
        console.warn('[session-status-bot-wake] a stopped session could not be described', error)
      }
    }
  })
  return () => {
    stopWatch()
    delivery.dispose()
  }
}

function createController(runtime: OrcaRuntimeService, directory: string): BotWakeController {
  const store = new BotWakeSettingsStore(directory)
  let stop: (() => void) | null = null
  let settings: SessionStatusBotWakeSettings | null = null

  const bots = () => runtime.bots.list().map(({ id, name }) => ({ id, name }))

  const apply = (next: SessionStatusBotWakeSettings): void => {
    stop?.()
    stop = null
    settings = next
    const { botId } = next
    // A bot deleted later is found out at send time; the bot list may not be loaded this early.
    if (next.enabled && botId && next.triggers.length > 0) {
      stop = startWatching(runtime, next, botId)
    }
  }

  const loaded = store
    .read()
    .then(apply)
    .catch((error: unknown) =>
      console.warn('[session-status-bot-wake] the watch could not start', error)
    )
  const current = async (): Promise<SessionStatusBotWakeSettings> => {
    await loaded
    return settings ?? (await store.read())
  }
  const view = async (): Promise<SessionStatusBotWakeView> => ({
    settings: await current(),
    bots: bots(),
    watching: stop !== null
  })

  return {
    view,
    update: async ({ botName, ...change }) => {
      const before = await current()
      let botId = change.botId === undefined ? before.botId : change.botId
      if (botName !== undefined) {
        const wanted = botName.toLowerCase()
        const named = bots().filter(
          (bot) => bot.name.toLowerCase() === wanted || bot.id === botName
        )
        if (named.length !== 1) {
          throw new InvalidArgumentError(named.length ? 'bot_name_ambiguous' : 'bot_not_found')
        }
        botId = named[0]!.id
      } else if (change.botId && !bots().some((bot) => bot.id === change.botId)) {
        throw new InvalidArgumentError('bot_not_found')
      }
      const next = { ...before, ...change, botId }
      if (next.enabled && !next.botId) {
        throw new InvalidArgumentError('Pick a bot before turning this on.')
      }
      await store.write(next)
      apply(next)
      return view()
    }
  }
}

const controllers = new WeakMap<OrcaRuntimeService, BotWakeController>()

/** Null for a runtime without a profile store (headless tests). */
export function botWakeControllerFor(runtime: OrcaRuntimeService): BotWakeController | null {
  const known = controllers.get(runtime)
  if (known) {
    return known
  }
  let directory: string | null | undefined
  try {
    directory = runtime.requireStore().getProfileStorageDirectory?.()
  } catch {
    return null
  }
  if (!directory) {
    return null
  }
  const controller = createController(runtime, directory)
  controllers.set(runtime, controller)
  return controller
}
