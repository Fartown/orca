// One per runtime: keeps that runtime's settings, and while they name a bot, watches the sessions
// of every host in contact (this computer and its paired Orca Servers) and mails that bot's Home
// Chat. Off or without a bot, nothing is subscribed, read or timed.
import type { AgentMessageSource } from '../../shared/agent-session/journal/agent-session-message-source'
import {
  quietHoursRemainingMs,
  type SessionStatusBotWakeSetInput,
  type SessionStatusBotWakeSettings,
  type SessionStatusBotWakeView
} from '../../shared/session-status-bot-wake/bot-wake-settings'
import { parseRemoteSessionKey } from '../../shared/session-status-bot-wake/remote-session-rows'
import {
  answerOfPaneChange,
  forgetUntoldQuestions,
  rememberToldQuestions,
  type ToldQuestions
} from '../../shared/session-status-bot-wake/session-answer-rules'
import {
  isSessionStopStillNews,
  type ObservedPaneChange,
  type SessionStop,
  type SessionStopRowFacts
} from '../../shared/session-status-bot-wake/session-stop-notice-rules'
import {
  sessionAnsweredNoticeText,
  sessionStopNoticeText,
  type SessionStopNotice
} from '../../shared/session-status-bot-wake/session-stop-notice-text'
import { runtimeBotChats } from '../bots/bot-chat-session'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/rpc-argument-errors'
import { BOT_WAKE_RATE_WINDOW_MS, BotWakeDelivery } from './bot-wake-delivery'
import { BotWakeSettingsStore } from './bot-wake-settings-store'
import { startLocalSessionStopSource } from './local-session-stop-source'
import { onRemoteSessionHostsProvided, remoteSessionHosts } from './remote-session-hosts'
import {
  remoteSessionServers,
  startRemoteSessionStopSource,
  type RemoteSessionStopSource
} from './remote-session-stop-source'
import { createSessionStopWatch, type SessionStopReading } from './session-stop-watch'
import { unrefTimer } from './unref-timer'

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

type SentTimes = Map<string, number[]>

function startWatching(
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
  const read = (stop: SessionStop): Promise<SessionStopReading<SessionStopNotice> | null> =>
    parseRemoteSessionKey(stop.paneKey)
      ? (remote?.read(stop) ?? Promise.resolve(null))
      : local.read(stop)

  const delivery = new BotWakeDelivery<SessionStopNotice>({
    now: Date.now,
    setTimer: unrefTimer,
    quietRemainingMs: (now) => localQuietRemainingMs(settings(), now),
    keyOf: (notice) => notice.paneKey,
    stillCurrent: async (notices) => {
      const current: SessionStopNotice[] = []
      for (const notice of notices) {
        const reading = await read(notice).catch(() => null)
        if (reading && isSessionStopStillNews(notice, reading.facts)) {
          current.push(reading.notice)
        }
      }
      return current
    },
    // A bot that is gone or refuses the turn loses this message; nothing retries.
    send: async (to, notices) => {
      told = rememberToldQuestions(told, notices)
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
  // An answer only lets the bot close what it asked for; it alerts no one, so quiet hours hold none.
  const answers = new BotWakeDelivery<SessionStopNotice>({
    now: Date.now,
    setTimer: unrefTimer,
    quietRemainingMs: () => 0,
    keyOf: (notice) => notice.paneKey,
    stillCurrent: (notices) => Promise.resolve([...notices]),
    send: (to, notices) => tell(to, sessionAnsweredNoticeText(notices))
  })
  const watch = createSessionStopWatch<SessionStopNotice>({
    setTimer: unrefTimer,
    settings,
    read,
    matured: (notice) => delivery.add(botId, notice)
  })
  const observe = (change: ObservedPaneChange, row: SessionStopRowFacts | null): void => {
    watch.observe(change, row)
    const result = answerOfPaneChange(told, change)
    told = result.told
    if (result.answered) {
      answers.add(botId, result.answered)
    }
  }
  const local = startLocalSessionStopSource(runtime, { observe, pendingKeys: watch.pendingKeys })
  const startRemote = (): void => {
    const hosts = remoteSessionHosts()
    if (hosts && !remote) {
      remote = startRemoteSessionStopSource({
        hosts: remoteSessionServers(hosts),
        observe,
        pendingKeys: watch.pendingKeys
      })
    }
  }
  // The desktop hands its paired servers in after the runtime is built.
  const stopAwaitingHosts = onRemoteSessionHostsProvided(startRemote)
  startRemote()
  return () => {
    stopAwaitingHosts()
    remote?.stop()
    local.stop()
    watch.stop()
    delivery.dispose()
    answers.dispose()
    told = new Map()
  }
}

function createController(runtime: OrcaRuntimeService, directory: string): BotWakeController {
  const store = new BotWakeSettingsStore(directory)
  let running: { botId: string; stop: () => void } | null = null
  let settings: SessionStatusBotWakeSettings | null = null
  const sentTimes: SentTimes = new Map()

  const bots = () => runtime.bots.list().map(({ id, name }) => ({ id, name }))

  const saveSent = (): void => {
    const now = Date.now()
    for (const [botId, times] of sentTimes) {
      const recent = times.filter((at) => now - at < BOT_WAKE_RATE_WINDOW_MS)
      if (recent.length > 0) {
        sentTimes.set(botId, recent)
      } else {
        sentTimes.delete(botId)
      }
    }
    store
      .writeSent(sentTimes)
      .catch((error: unknown) =>
        console.warn('[session-status-bot-wake] the hourly cap could not be saved', error)
      )
  }

  const apply = (next: SessionStatusBotWakeSettings): void => {
    settings = next
    // A bot deleted later is found out at send time; the bot list may not be loaded this early.
    const wanted = next.enabled && next.botId && next.triggers.length > 0 ? next.botId : null
    // Timing, triggers and quiet hours are read as they are needed: only another bot, or off, ends
    // what is being timed and held.
    if (running?.botId === wanted) {
      return
    }
    running?.stop()
    running = wanted
      ? {
          botId: wanted,
          stop: startWatching(runtime, () => settings ?? next, wanted, {
            times: sentTimes,
            changed: saveSent
          })
        }
      : null
  }

  const loaded = Promise.all([store.read(), store.readSent()])
    .then(([saved, sent]) => {
      for (const [botId, times] of sent) {
        sentTimes.set(botId, times)
      }
      apply(saved)
    })
    .catch((error: unknown) =>
      console.warn('[session-status-bot-wake] the watch could not start', error)
    )
  const current = async (): Promise<SessionStatusBotWakeSettings> => {
    await loaded
    return settings ?? (await store.read())
  }
  const view = async (): Promise<SessionStatusBotWakeView> => {
    const saved = await current()
    const known = bots()
    return {
      settings: saved,
      bots: known,
      // A deleted bot can be told nothing, so nothing counts as watched for it.
      watching: running !== null && known.some((bot) => bot.id === running?.botId)
    }
  }

  return {
    view,
    update: async (change) => {
      const before = await current()
      if (change.botId && !bots().some((bot) => bot.id === change.botId)) {
        throw new InvalidArgumentError(`No bot with id "${change.botId}" on this Orca.`)
      }
      const next = { ...before, ...change }
      if (next.enabled && !next.botId) {
        throw new InvalidArgumentError(
          change.botId === null
            ? 'Turn this off before clearing its bot.'
            : 'Pick a bot before turning this on.'
        )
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
