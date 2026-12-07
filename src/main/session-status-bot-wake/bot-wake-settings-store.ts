import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  DEFAULT_SESSION_STATUS_BOT_WAKE_SETTINGS,
  SessionStatusBotWakeSettingsSchema,
  type SessionStatusBotWakeSettings
} from '../../shared/session-status-bot-wake/bot-wake-settings'

export const BOT_WAKE_SETTINGS_FILENAME = 'session-status-bot-wake.json'
export const BOT_WAKE_SENT_FILENAME = 'session-status-bot-wake-sent.json'

/** The settings of the runtime that observes the sessions, kept in that runtime's own data directory. */
export class BotWakeSettingsStore {
  private readonly path: string
  private readonly sentPath: string
  private writes: Promise<void> = Promise.resolve()

  constructor(profileDirectory: string) {
    this.path = join(profileDirectory, BOT_WAKE_SETTINGS_FILENAME)
    this.sentPath = join(profileDirectory, BOT_WAKE_SENT_FILENAME)
  }

  /** A missing or unreadable file reads as the defaults: off. */
  async read(): Promise<SessionStatusBotWakeSettings> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch {
      return DEFAULT_SESSION_STATUS_BOT_WAKE_SETTINGS
    }
    try {
      const parsed = SessionStatusBotWakeSettingsSchema.safeParse({
        ...DEFAULT_SESSION_STATUS_BOT_WAKE_SETTINGS,
        ...JSON.parse(text)
      })
      return parsed.success ? parsed.data : DEFAULT_SESSION_STATUS_BOT_WAKE_SETTINGS
    } catch {
      return DEFAULT_SESSION_STATUS_BOT_WAKE_SETTINGS
    }
  }

  write(settings: SessionStatusBotWakeSettings): Promise<void> {
    return this.replace(this.path, settings)
  }

  /** Per bot, when its recent messages were delivered: the hourly cap survives a restart. */
  async readSent(): Promise<Map<string, number[]>> {
    const sent = new Map<string, number[]>()
    try {
      const parsed: unknown = JSON.parse(await readFile(this.sentPath, 'utf8'))
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        for (const [botId, times] of Object.entries(parsed)) {
          if (Array.isArray(times)) {
            sent.set(
              botId,
              times.filter((at): at is number => typeof at === 'number' && Number.isFinite(at))
            )
          }
        }
      }
    } catch {
      // A missing or unreadable file reads as nothing sent.
    }
    return sent
  }

  writeSent(sent: ReadonlyMap<string, readonly number[]>): Promise<void> {
    return this.replace(this.sentPath, Object.fromEntries(sent))
  }

  private replace(path: string, value: unknown): Promise<void> {
    const next = this.writes.then(async () => {
      const staged = `${path}.${randomUUID()}.tmp`
      await mkdir(dirname(path), { recursive: true })
      try {
        await writeFile(staged, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
        await rename(staged, path)
      } catch (error) {
        await rm(staged, { force: true })
        throw error
      }
    })
    this.writes = next.catch(() => {})
    return next
  }
}
