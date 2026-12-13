// One per runtime: keeps that runtime's settings, and while they name a bot, watches the sessions
// of every host in contact (this computer and its paired Orca Servers) and mails that bot's Home
// Chat. Off or without a bot, nothing is subscribed, read or timed.
import type {
  SessionStatusBotWakeSetInput,
  SessionStatusBotWakeSettings,
  SessionStatusBotWakeView
} from '../../shared/session-status-bot-wake/bot-wake-settings'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/rpc-argument-errors'
import { BOT_WAKE_RATE_WINDOW_MS } from './bot-wake-delivery'
import { BotWakeSettingsStore } from './bot-wake-settings-store'
import { startTellingSessionStops, type SentTimes } from './session-stop-telling'

export type BotWakeController = {
  view: () => Promise<SessionStatusBotWakeView>
  update: (input: SessionStatusBotWakeSetInput) => Promise<SessionStatusBotWakeView>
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
          stop: startTellingSessionStops(runtime, () => settings ?? next, wanted, {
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
