import { LOCAL_COMMAND_FLAGS } from '../arguments/args'
import type { CommandSpec } from '../discovery/command-spec'
import type { HandlerGroup } from '../dispatch/handler-group-manifest'

const LISTED_BY = 'IDs are in `workspaceComments` of `orca file comments <file> --json`.'

/** Registered before `file comments <file>`, whose file would otherwise take the word `reply` or `resolve`. */
export const MARKDOWN_NOTE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['file', 'comments', 'reply'],
    summary: 'Reply to a comment on a document in the current workspace',
    usage: 'orca file comments reply <comment-id> --body <text> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'body'],
    positionalArgs: ['id'],
    examples: ['orca file comments reply 3f9c2a --body "Rewrote the paragraph as a list."'],
    notes: [LISTED_BY]
  },
  {
    path: ['file', 'comments', 'resolve'],
    summary: 'Mark a comment on a document in the current workspace as resolved',
    usage: 'orca file comments resolve <comment-id> [--body <text>] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'body'],
    positionalArgs: ['id'],
    examples: [
      'orca file comments resolve 3f9c2a',
      'orca file comments resolve 3f9c2a --body "Fixed the date."'
    ],
    notes: [LISTED_BY]
  }
]

export const MARKDOWN_NOTE_HANDLER_GROUP: HandlerGroup = {
  name: 'markdown-notes',
  keys: MARKDOWN_NOTE_COMMAND_SPECS.map((spec) => spec.path.join(' ')),
  load: async () => (await import('./note-handlers.js')).MARKDOWN_NOTE_HANDLERS
}

export const MARKDOWN_NOTE_FLAG_HELP = Object.fromEntries(
  MARKDOWN_NOTE_HANDLER_GROUP.keys.map((key) => [
    key,
    {
      id: '--id <comment-id>      Comment ID from `orca file comments <file>`',
      body:
        key === 'file comments reply'
          ? '--body <text>          The reply'
          : '--body <text>          A reply to add before resolving'
    }
  ])
)
