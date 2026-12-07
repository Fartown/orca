import type { SessionStatusBotWakeView } from '../../shared/session-status-bot-wake/bot-wake-settings'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'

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

// Read-only: the owner changes these in Settings, so an agent's CLI cannot point the notices at itself.
export const SESSION_STATUS_BOT_WAKE_CLI_HANDLERS: Record<string, CommandHandler> = {
  'session-status-bot-wake status': async (ctx) => {
    const response = await ctx.client.call<SessionStatusBotWakeView>('sessionStatusBotWake.get')
    printResult(response, ctx.json, formatView)
  }
}
