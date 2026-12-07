import {
  BOT_WAKE_MAX_DELAY_SECONDS,
  BOT_WAKE_MIN_DELAY_SECONDS,
  SESSION_STOP_KINDS,
  type SessionStatusBotWakeSetInput,
  type SessionStatusBotWakeView,
  type SessionStopKind
} from '../../shared/session-status-bot-wake/bot-wake-settings'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'
import {
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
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

function triggersFlag(ctx: HandlerContext): SessionStopKind[] | undefined {
  const raw = getOptionalStringFlag(ctx.flags, 'triggers')
  if (raw === undefined) {
    return undefined
  }
  const named = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const triggers = SESSION_STOP_KINDS.filter((kind) => named.includes(kind))
  if (triggers.length === 0 || triggers.length !== new Set(named).size) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--triggers takes a comma-separated list of: ${SESSION_STOP_KINDS.join(', ')}; got "${raw}"`
    )
  }
  return triggers
}

function delayFlag(ctx: HandlerContext, name: string): number | undefined {
  const seconds = getOptionalPositiveIntegerFlag(ctx.flags, name)
  if (
    seconds !== undefined &&
    (seconds < BOT_WAKE_MIN_DELAY_SECONDS || seconds > BOT_WAKE_MAX_DELAY_SECONDS)
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--${name} takes whole seconds between ${BOT_WAKE_MIN_DELAY_SECONDS} and ${BOT_WAKE_MAX_DELAY_SECONDS}; got ${seconds}`
    )
  }
  return seconds
}

function quietHoursFlag(ctx: HandlerContext): SessionStatusBotWakeSetInput['quietHours'] {
  const raw = getOptionalStringFlag(ctx.flags, 'quiet-hours')?.trim()
  if (raw === undefined) {
    return undefined
  }
  if (raw === 'off') {
    return { enabled: false, start: '22:00', end: '08:00' }
  }
  const match = /^((?:[01]\d|2[0-3]):[0-5]\d)-((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(raw)
  if (!match?.[1] || !match[2]) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--quiet-hours takes a 24-hour range such as 22:00-08:00, or off; got "${raw}"`
    )
  }
  return { enabled: true, start: match[1], end: match[2] }
}

async function set(ctx: HandlerContext, change: SessionStatusBotWakeSetInput): Promise<void> {
  const response = await ctx.client.call<SessionStatusBotWakeView>(
    'sessionStatusBotWake.set',
    change
  )
  printResult(response, ctx.json, formatView)
}

export const SESSION_STATUS_BOT_WAKE_CLI_HANDLERS: Record<string, CommandHandler> = {
  'session-status-bot-wake status': async (ctx) => {
    const response = await ctx.client.call<SessionStatusBotWakeView>('sessionStatusBotWake.get')
    printResult(response, ctx.json, formatView)
  },

  'session-status-bot-wake enable': async (ctx) => {
    const triggers = triggersFlag(ctx)
    const attentionDelaySeconds = delayFlag(ctx, 'attention-delay-seconds')
    const finishedDelaySeconds = delayFlag(ctx, 'finished-delay-seconds')
    const quietHours = quietHoursFlag(ctx)
    await set(ctx, {
      enabled: true,
      botName: getRequiredStringFlag(ctx.flags, 'bot'),
      ...(triggers ? { triggers } : {}),
      ...(attentionDelaySeconds !== undefined ? { attentionDelaySeconds } : {}),
      ...(finishedDelaySeconds !== undefined ? { finishedDelaySeconds } : {}),
      ...(quietHours ? { quietHours } : {})
    })
  },

  'session-status-bot-wake disable': (ctx) => set(ctx, { enabled: false })
}
