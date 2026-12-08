import type { SessionStatusBotWakeView } from '../../shared/session-status-bot-wake/bot-wake-settings'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'

function formatView({ settings, bots, watching }: SessionStatusBotWakeView): string {
  const bot = bots.find((entry) => entry.id === settings.botId)
  const botLine = bot
    ? escapeTerminalControlCharacters(bot.name, true)
    : settings.botId
      ? `${escapeTerminalControlCharacters(settings.botId, true)} (no longer exists)`
      : 'none'
  const { quietHours } = settings
  const state = watching
    ? ' (watching sessions)'
    : settings.enabled && settings.botId && !bot
      ? ' (not watching: its bot no longer exists; choose another in Settings)'
      : ''
  return [
    `Enabled: ${settings.enabled ? 'yes' : 'no'}${state}`,
    `Bot: ${botLine}`,
    `Bots on this Orca: ${bots.map((entry) => escapeTerminalControlCharacters(entry.name, true)).join(', ') || 'none'}`,
    `Triggers: ${settings.triggers.join(', ') || 'none'}`,
    `Delay: ${settings.attentionDelaySeconds}s for needs-input and errored, ${settings.finishedDelaySeconds}s for turn-finished`,
    `Quiet hours: ${quietHours.enabled ? `${quietHours.start}-${quietHours.end}` : 'off'}`
  ].join('\n')
}

export const SESSION_STATUS_BOT_WAKE_SETTINGS_ONLY =
  'Turning this on or off and changing its bot, triggers, delays or quiet hours is done in Orca’s Settings. The CLI is read-only: orca session-status-bot-wake status'

// No call is made: the names only exist so that typing them says where the change is made.
const settingsOnly: CommandHandler = async () => {
  throw new RuntimeClientError('invalid_argument', SESSION_STATUS_BOT_WAKE_SETTINGS_ONLY)
}

// Read-only: the owner changes these in Settings, so an agent's CLI cannot point the notices at itself.
export const SESSION_STATUS_BOT_WAKE_CLI_HANDLERS: Record<string, CommandHandler> = {
  'session-status-bot-wake status': async (ctx) => {
    const response = await ctx.client.call<SessionStatusBotWakeView>('sessionStatusBotWake.get')
    printResult(response, ctx.json, formatView)
  },
  'session-status-bot-wake enable': settingsOnly,
  'session-status-bot-wake disable': settingsOnly
}
