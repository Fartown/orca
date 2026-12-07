import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  DEFAULT_SESSION_STATUS_BOT_WAKE_SETTINGS,
  SessionStatusBotWakeSettingsSchema,
  type SessionStatusBotWakeSettings
} from '../../shared/session-status-bot-wake/bot-wake-settings'

export const BOT_WAKE_SETTINGS_FILENAME = 'session-status-bot-wake.json'

/** The settings of the runtime that observes the sessions, kept in that runtime's own data directory. */
export class BotWakeSettingsStore {
  private readonly path: string
  private writes: Promise<void> = Promise.resolve()

  constructor(profileDirectory: string) {
    this.path = join(profileDirectory, BOT_WAKE_SETTINGS_FILENAME)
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
    const next = this.writes.then(async () => {
      const staged = `${this.path}.${randomUUID()}.tmp`
      await mkdir(dirname(this.path), { recursive: true })
      try {
        await writeFile(staged, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
        await rename(staged, this.path)
      } catch (error) {
        await rm(staged, { force: true })
        throw error
      }
    })
    this.writes = next.catch(() => {})
    return next
  }
}
