import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { SessionNotesRequest } from '../../shared/session-notes/contract'
import type { CommandSpec } from '../discovery/command-spec'
import type { HandlerGroup } from '../dispatch/handler-group-manifest'

function note(
  op: SessionNotesRequest['op'],
  summary: string,
  ...args: ('id' | 'text')[]
): CommandSpec {
  const command = ['orca note', op, ...args.map((arg) => `<${arg}>`)].join(' ')
  return {
    path: ['note', op],
    summary,
    usage: `${command} [--session <session-id>] [--json]`,
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'session', ...args],
    positionalArgs: args,
    destructive: op === 'delete',
    notes: [
      'Defaults to the calling chat or terminal agent. For a paired host, pass --environment <host> and --session <id> from `orca agent list --environment <host>`.'
    ]
  }
}

export const SESSION_NOTE_COMMAND_SPECS = [
  note('add', 'Save text or a link in the session’s notes', 'text'),
  note('list', 'List all notes and their IDs for this session'),
  note('get', 'Read one session note', 'id'),
  note('update', 'Replace the text of a session note', 'id', 'text'),
  note('delete', 'Delete a session note', 'id')
]

export const SESSION_NOTE_HANDLER_GROUP: HandlerGroup = {
  name: 'session-notes',
  keys: SESSION_NOTE_COMMAND_SPECS.map((spec) => spec.path.join(' ')),
  load: async () => (await import('./note-handlers.js')).SESSION_NOTE_HANDLERS
}

export const SESSION_NOTE_FLAG_HELP = Object.fromEntries(
  SESSION_NOTE_HANDLER_GROUP.keys.map((key) => [
    key,
    {
      session:
        key === 'note list' || key === 'note get'
          ? '--session <id>         Orca session ID or a provider conversation ID unique on this host'
          : '--session <id>         Orca session ID, with or without the orca_session_id: prefix',
      id: '--id <id>              Note ID from `orca note list`',
      text: '--text <text>          Note text or link'
    }
  ])
)
