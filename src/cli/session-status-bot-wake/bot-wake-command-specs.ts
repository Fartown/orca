import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'

export const SESSION_STATUS_BOT_WAKE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['session-status-bot-wake', 'status'],
    summary: 'Show whether stopped sessions wake a bot, and which bot',
    usage: 'orca session-status-bot-wake status [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'Shows the Orca this CLI talks to: that Orca keeps the setting, watches its own sessions and those of the paired Orca Servers and SSH hosts it is in contact with, and mails one of its own bots. Pass --environment <server> to read a paired Orca Server’s own setting instead.',
      'Read-only. The owner turns this on or off and chooses the bot, triggers, delays and quiet hours in Orca’s Settings.'
    ],
    examples: ['orca session-status-bot-wake status --json']
  },
  ...(['enable', 'disable'] as const).map((name): CommandSpec => ({
    path: ['session-status-bot-wake', name],
    summary: 'Not available from the CLI: change this in Orca’s Settings',
    usage: `orca session-status-bot-wake ${name}`,
    // The flags an earlier build took, so typing them still reaches the explanation.
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'bot',
      'triggers',
      'attention-delay-seconds',
      'finished-delay-seconds',
      'quiet-hours',
      'clear-bot'
    ],
    notes: [
      'Changes nothing: it prints where the change is made and exits non-zero. The CLI is read-only: use `orca session-status-bot-wake status`.'
    ]
  }))
]
