// While a bot is named: hears every host's session changes, times stops, finds the bot's items
// that follow each session, and mails the bot's Home Chat. Everything here ends with its stop.
import type { AgentMessageSource } from '../../shared/agent-session/journal/agent-session-message-source'
import {
  quietHoursRemainingMs,
  type SessionStatusBotWakeSettings
} from '../../shared/session-status-bot-wake/bot-wake-settings'
import { parseRemoteSessionKey } from '../../shared/session-status-bot-wake/remote-session-rows'
import {
  answerOfPaneChange,
  forgetUntoldQuestions,
  rememberToldQuestions,
  type ToldQuestions
} from '../../shared/session-status-bot-wake/session-answer-rules'
import {
  itemsOwedResume,
  itemsOwedStop,
  SESSION_RESUMED_WHY,
  SESSION_STOPPED_WHY
} from '../../shared/session-status-bot-wake/item-session-follow-rules'
import {
  isSessionStopRead,
  isSessionStopStillNews,
  type ObservedPaneChange,
  type SessionStop,
  type SessionStopRowFacts
} from '../../shared/session-status-bot-wake/session-stop-notice-rules'
import {
  sessionAnsweredNoticeText,
  sessionItemLine,
  sessionStopNoticeText,
  type SessionStopNotice
} from '../../shared/session-status-bot-wake/session-stop-notice-text'
import { runtimeBotChats } from '../bots/chats/bot-chat-session'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { BotWakeDelivery } from './bot-wake-delivery'
import { createItemSessionFollowers } from './item-session-followers'
import { startLocalSessionStopSource } from './local-session-stop-source'
import { onRemoteSessionHostsProvided, remoteSessionHosts } from './remote-session-hosts'
import {
  remoteSessionServers,
  startRemoteSessionStopSource,
  type RemoteSessionStopSource
} from './remote-session-stop-source'
import {
  createSessionStopWatch,
  type SessionBaseline,
  type SessionStopReading
} from './session-stop-watch'
import { unrefTimer } from './unref-timer'

function localQuietRemainingMs(settings: SessionStatusBotWakeSettings, now: number): number {
  const date = new Date(now)
  return quietHoursRemainingMs(
    settings.quietHours,
    date.getHours() * 60 + date.getMinutes(),
    date.getSeconds() * 1000 + date.getMilliseconds()
  )
}

// Orca itself writes the notice: naming the stopped sessions as senders would read as mail from them.
const NOTICE_SENDER: AgentMessageSource = {
  kind: 'agent',
  senders: [
    {
      party: { address: 'orca:session-status-bot-wake', terminalHandle: null, orcaSessionId: null },
      name: '会话状态',
      relation: 'none'
    }
  ],
  orchestration: null
}

export type SentTimes = Map<string, number[]>

/** Watches until the returned stop is called. */
export function startTellingSessionStops(
  runtime: OrcaRuntimeService,
  settings: () => SessionStatusBotWakeSettings,
  botId: string,
  sent: { times: SentTimes; changed: () => void }
): () => void {
  const chats = runtimeBotChats(runtime)
  const tell = (to: string, text: string): Promise<boolean> =>
    chats.sendToChat(to, 'owner', text, NOTICE_SENDER).then(
      ({ outcome }) => {
        if (outcome.kind === 'refused') {
          console.warn('[session-status-bot-wake] the bot refused the notice', outcome.refusal)
          return false
        }
        return true
      },
      (error: unknown) => {
        console.warn('[session-status-bot-wake] the bot was not told', error)
        return false
      }
    )
  let told: ToldQuestions = new Map()
  let remote: RemoteSessionStopSource | null = null
  let stopped = false
  const followers = createItemSessionFollowers(botId, {
    now: Date.now,
    store: () => runtime.botItems.existingStore(),
    changed: (items) => runtime.botItems.changed(items)
  })
  // Without the items store nothing follows anything: the session is told by the unread rule alone.
  const following = (orcaSessionId: string | null | undefined) =>
    followers.of(orcaSessionId).catch((error: unknown) => {
      console.warn(
        '[session-status-bot-wake] the items following a session could not be read',
        error
      )
      return []
    })
  const readSource = (stop: SessionStop): Promise<SessionStopReading<SessionStopNotice> | null> =>
    parseRemoteSessionKey(stop.paneKey)
      ? (remote?.read(stop) ?? Promise.resolve(null))
      : local.read(stop)
  /** The session as its host reports it now, with the bot's items that follow it. */
  const read = async (stop: SessionStop): Promise<SessionStopReading<SessionStopNotice> | null> => {
    const reading = await readSource(stop)
    if (!reading) {
      return null
    }
    const items = await following(reading.notice.orcaSessionId)
    return {
      facts: {
        ...reading.facts,
        followed: itemsOwedStop(items, reading.facts.stateStartedAt).length > 0
      },
      notice: {
        ...reading.notice,
        items: items.map((item) => item.number),
        seen: isSessionStopRead(stop, reading.facts)
      }
    }
  }
  const clock = (at: number): string =>
    new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  /** Orca's line on every item the notice's change is news to, written before the bot is told. */
  const noteItems = async (
    notices: readonly SessionStopNotice[],
    change: 'resumed' | 'stopped'
  ): Promise<void> => {
    for (const notice of notices) {
      const items = await following(notice.orcaSessionId)
      const at = change === 'resumed' ? (notice.resumedAt ?? Date.now()) : notice.stateStartedAt
      const owed = change === 'resumed' ? itemsOwedResume(items, at) : itemsOwedStop(items, at)
      await followers.note(
        owed,
        change === 'resumed' ? SESSION_RESUMED_WHY : SESSION_STOPPED_WHY,
        sessionItemLine(notice, change, clock(at))
      )
    }
  }

  const delivery = new BotWakeDelivery<SessionStopNotice>({
    now: Date.now,
    setTimer: unrefTimer,
    quietRemainingMs: (now) => localQuietRemainingMs(settings(), now),
    keyOf: (notice) => notice.paneKey,
    stillCurrent: async (notices) => {
      const current: SessionStopNotice[] = []
      for (const notice of notices) {
        const reading = await read(notice).catch(() => null)
        if (reading && isSessionStopStillNews(notice, reading.facts, Date.now())) {
          current.push(reading.notice)
        }
      }
      return current
    },
    // A bot that is gone or refuses the turn loses this message; nothing retries.
    send: async (to, notices) => {
      told = rememberToldQuestions(told, notices)
      await noteItems(notices, 'stopped')
      const delivered = await tell(to, sessionStopNoticeText(notices))
      if (!delivered) {
        told = forgetUntoldQuestions(told, notices)
      }
      return delivered
    },
    sentBefore: (to) => sent.times.get(to) ?? [],
    sentChanged: (to, sentAt) => {
      sent.times.set(to, [...sentAt])
      sent.changed()
    }
  })
  // A resume only lets the bot bring its items up to date; it alerts no one, so quiet hours hold none.
  const answers = new BotWakeDelivery<SessionStopNotice>({
    now: Date.now,
    setTimer: unrefTimer,
    quietRemainingMs: () => 0,
    keyOf: (notice) => notice.paneKey,
    stillCurrent: (notices) => Promise.resolve([...notices]),
    send: async (to, notices) => {
      const named: SessionStopNotice[] = []
      for (const notice of notices) {
        const items = await following(notice.orcaSessionId)
        named.push({ ...notice, items: items.map((item) => item.number) })
      }
      await noteItems(named, 'resumed')
      return tell(to, sessionAnsweredNoticeText(named))
    }
  })
  const watch = createSessionStopWatch<SessionStopNotice>({
    now: Date.now,
    setTimer: unrefTimer,
    settings,
    read,
    matured: (notice) => delivery.add(botId, notice)
  })
  /** A session back at work that an item still says is awaited, though no question of it was told. */
  const resumedForItems = async (paneKey: string, row: SessionStopRowFacts): Promise<void> => {
    if (row.excluded || !row.orcaSessionId) {
      return
    }
    const items = await following(row.orcaSessionId)
    if (stopped || itemsOwedResume(items, row.stateStartedAt).length === 0) {
      return
    }
    const reading = await readSource({
      paneKey,
      kind: 'turn-finished',
      stateStartedAt: row.stateStartedAt
    })
    // A session that already moved on is told by its next stop instead.
    if (
      stopped ||
      !reading ||
      reading.facts.excluded ||
      reading.facts.phase !== 'working' ||
      reading.facts.stateStartedAt !== row.stateStartedAt
    ) {
      return
    }
    answers.add(botId, {
      ...reading.notice,
      resumedAt: row.stateStartedAt,
      resumedForItems: true
    })
  }
  const resumed = (paneKey: string, row: SessionStopRowFacts): void => {
    resumedForItems(paneKey, row).catch((error: unknown) =>
      console.warn('[session-status-bot-wake] a resumed session could not be read', error)
    )
  }
  const observe = (change: ObservedPaneChange, row: SessionStopRowFacts | null): void => {
    watch.observe(change, row)
    const result = answerOfPaneChange(told, change)
    told = result.told
    if (result.answered) {
      answers.add(botId, { ...result.answered, resumedAt: Date.now() })
    } else if (change.kind === 'moved' && change.to === 'working' && row) {
      resumed(change.paneKey, row)
    }
  }
  /** A session as first seen after a start or regained contact. It begins no stay by itself, but a
   *  state newer than an item following it is owed to the bot as if it had just been entered. */
  const baseline = (session: SessionBaseline): void => {
    const { paneKey, phase, row } = session
    if (row.excluded || !row.orcaSessionId) {
      return
    }
    if (phase === 'working') {
      resumed(paneKey, row)
      return
    }
    following(row.orcaSessionId)
      .then((items) => {
        if (!stopped && itemsOwedStop(items, row.stateStartedAt).length > 0) {
          watch.observe(
            {
              kind: 'moved',
              paneKey,
              transition: phase === 'done' ? 'turn-finished' : 'needs-input',
              to: phase
            },
            row
          )
        }
      })
      .catch(() => {})
  }
  const sources = { observe, pendingKeys: watch.pendingKeys, baseline }
  const local = startLocalSessionStopSource(runtime, sources)
  const startRemote = (): void => {
    const hosts = remoteSessionHosts()
    if (hosts && !remote) {
      remote = startRemoteSessionStopSource({ hosts: remoteSessionServers(hosts), ...sources })
    }
  }
  // The desktop hands its paired servers in after the runtime is built.
  const stopAwaitingHosts = onRemoteSessionHostsProvided(startRemote)
  startRemote()
  return () => {
    stopped = true
    stopAwaitingHosts()
    remote?.stop()
    local.stop()
    watch.stop()
    delivery.dispose()
    answers.dispose()
    told = new Map()
  }
}
