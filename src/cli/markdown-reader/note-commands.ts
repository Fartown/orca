import { LOCAL_COMMAND_FLAGS } from '../arguments/args'
import type { CommandSpec } from '../discovery/command-spec'
import type { HandlerGroup } from '../dispatch/handler-group-manifest'

const LISTED_BY = 'IDs are in `workspaceComments` of `orca file comments --json`.'

/** `file comments <file>` is the last: its file would take the word `reply`, `resolve` or `reopen`. */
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
  },
  {
    path: ['file', 'comments', 'reopen'],
    summary: 'Mark a resolved comment in the current workspace as unresolved again',
    usage: 'orca file comments reopen <comment-id> [--body <text>] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'body'],
    positionalArgs: ['id'],
    examples: ['orca file comments reopen 3f9c2a --body "The date is wrong again."'],
    notes: [LISTED_BY]
  },
  {
    path: ['file', 'comments'],
    summary: 'List comments on a file, or on every document in the current workspace',
    usage: 'orca file comments [<file>] [--status all|unresolved|resolved] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'file', 'status'],
    positionalArgs: ['file'],
    examples: [
      'orca file comments --status unresolved',
      'orca file comments ./notes.md --json',
      'orca file comments ./notes.md --status resolved --json'
    ],
    notes: [
      'Each comment names its file and the lines its text is on now; `lines` says when that text has changed since.',
      'With a file, `comments` also has what readers of its shared page wrote.'
    ]
  }
]

export const MARKDOWN_NOTE_HANDLER_GROUP: HandlerGroup = {
  name: 'markdown-notes',
  keys: MARKDOWN_NOTE_COMMAND_SPECS.map((spec) => spec.path.join(' ')),
  load: async () => (await import('./note-handlers.js')).MARKDOWN_NOTE_HANDLERS
}

const ID = '--id <comment-id>      Comment ID from `orca file comments`'

export const MARKDOWN_NOTE_FLAG_HELP = {
  'file comments reply': { id: ID, body: '--body <text>          The reply' },
  'file comments resolve': {
    id: ID,
    body: '--body <text>          A reply to add before resolving'
  },
  'file comments reopen': { id: ID, body: '--body <text>          A reply that says why' },
  'file comments': {
    file: '--file <path>          One document; every document in the workspace without it',
    status: '--status <status>      all (default), unresolved or resolved'
  }
}
