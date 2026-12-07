import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'

const HOST_NOTE =
  'Applies to the Orca this CLI talks to: that Orca keeps the setting, watches its own sessions and those of the paired Orca Servers and SSH hosts it is in contact with, and mails one of its own bots. Pass --environment <server> to read a paired Orca Server’s own setting instead.'

const OWNER_NOTE =
  'Only the owner changes this, in Orca’s Settings: an agent’s CLI is refused, so an agent cannot point the notices at itself.'

export const SESSION_STATUS_BOT_WAKE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['session-status-bot-wake', 'status'],
    summary: 'Show whether stopped sessions wake a bot, and which bot',
    usage: 'orca session-status-bot-wake status [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [HOST_NOTE],
    examples: ['orca session-status-bot-wake status --json']
  },
  {
    path: ['session-status-bot-wake', 'enable'],
    summary: 'Tell a bot when a session you opened stops and stays unread',
    usage:
      'orca session-status-bot-wake enable --bot <name|id> [--triggers <needs-input,turn-finished,errored>] [--attention-delay-seconds <n>] [--finished-delay-seconds <n>] [--quiet-hours <HH:MM-HH:MM|off>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'bot',
      'triggers',
      'attention-delay-seconds',
      'finished-delay-seconds',
      'quiet-hours'
    ],
    notes: [
      'A session that needs input, finished, or failed is told to the bot’s Home Chat once it has stayed unread, in that same state, for its delay. Defaults: 180 seconds for needs-input and errored, 600 for turn-finished.',
      'Nothing is sent during quiet hours (22:00-08:00 by default, the Orca host’s local time); sessions that stop then are told together when they end.',
      'Flags left out keep their saved values.',
      OWNER_NOTE,
      HOST_NOTE
    ],
    examples: [
      'orca session-status-bot-wake enable --bot Helper',
      'orca session-status-bot-wake enable --bot Helper --attention-delay-seconds 30 --quiet-hours off'
    ]
  },
  {
    path: ['session-status-bot-wake', 'disable'],
    summary: 'Stop telling a bot about stopped sessions',
    usage: 'orca session-status-bot-wake disable [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: ['The other saved choices stay; pending notices are dropped.', OWNER_NOTE, HOST_NOTE],
    examples: ['orca session-status-bot-wake disable']
  }
]
