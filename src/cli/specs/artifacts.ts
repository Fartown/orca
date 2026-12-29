import type { CommandSpec } from '../discovery/command-spec'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'

// Why kept: `--api-url` is still parsed so the handler can explain that local network sharing has no API URL.
const RETIRED_CLOUD_FLAGS = ['api-url']

function readerComments(path: string[], summary: string): CommandSpec {
  const command = `orca ${path.join(' ')}`
  return {
    path,
    summary,
    usage: `${command} <file> [--json]`,
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'file'],
    positionalArgs: ['file'],
    examples: [`${command} ./notes.md --json`]
  }
}

const SHARE_NOTES = [
  'Share only when the user explicitly asks to share through Orca. A request for "a link" or "a page" is not that, and a provider the user names wins.',
  'Share the file the user named, by its own path, also when it is outside the workspace. Do not share a copy of it or put a link together yourself.',
  'The link opens the whole workspace that holds the file, on the local network, while Orca is open on that computer. For a file outside every workspace, or with --folder, it opens only the folder of the file.',
  'A Markdown page lists on its left the Markdown documents around this one, and never scripts or other files. When the workspace has too many to list, it lists only the same folder and this command prints a warning.',
  'Only a person can turn sharing on (Settings → Artifacts). On artifact_sharing_disabled, artifact_share_orca_not_running or artifact_share_host_unreachable nothing was shared: do not retry, tell the user what the error names.'
]

export const ARTIFACT_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['artifacts', 'share'],
    summary: 'Share a file on the local network from the computer that holds it',
    usage: 'orca artifacts share <file> [--folder] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, ...RETIRED_CLOUD_FLAGS, 'file', 'folder'],
    booleanFlags: ['folder'],
    positionalArgs: ['file'],
    notes: SHARE_NOTES,
    examples: [
      'orca artifacts share ./report.html',
      'orca artifacts share ./notes.md --json',
      'orca artifacts share ./guide/README.md --folder'
    ]
  },
  {
    path: ['artifacts', 'update'],
    summary: 'Not needed: links read the saved file directly',
    usage: 'orca artifacts update <file> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, ...RETIRED_CLOUD_FLAGS, 'file'],
    positionalArgs: ['file']
  },
  {
    path: ['artifacts', 'unshare'],
    destructive: true,
    summary: 'Stop sharing the workspace that contains a file',
    usage: 'orca artifacts unshare <file> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, ...RETIRED_CLOUD_FLAGS, 'file'],
    positionalArgs: ['file']
  },
  {
    path: ['artifacts', 'list'],
    summary: 'List shared workspaces on this computer and connected computers',
    usage: 'orca artifacts list [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, ...RETIRED_CLOUD_FLAGS, 'cursor']
  },
  {
    path: ['artifacts', 'delete'],
    aliases: [['artifacts', 'rm']],
    destructive: true,
    summary: 'Stop sharing the workspace a link or token belongs to',
    usage: 'orca artifacts delete <link-or-token> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, ...RETIRED_CLOUD_FLAGS, 'id'],
    positionalArgs: ['id']
  },
  readerComments(
    ['artifacts', 'comments', 'list'],
    'Read comments left on a shared Markdown page, with source lines and quoted text'
  ),
  {
    path: ['artifacts', 'comments', 'delete'],
    aliases: [['artifacts', 'comments', 'rm']],
    destructive: true,
    summary: 'Delete reader comments on a shared file, and the review notes they became here',
    usage: 'orca artifacts comments delete <file> (<comment-id>... | --all) [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'file', 'id', 'all'],
    positionalArgs: ['file', 'id'],
    variadicPositional: true,
    repeatableFlags: ['id'],
    examples: [
      'orca artifacts comments delete ./notes.md Qx3vR0pL8sTy2KmA',
      'orca artifacts comments delete ./notes.md --all'
    ]
  },
  {
    path: ['artifacts', 'service', 'status'],
    summary: 'Show the local network share service on the computer running this command',
    usage: 'orca artifacts service status [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS]
  }
]
