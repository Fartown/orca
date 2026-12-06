import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'

export const PROJECT_SESSIONS_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['project', 'sessions'],
    summary:
      'List active sessions for the current project across local, SSH, WSL, and paired hosts',
    usage:
      'orca project sessions [--project <selector|id|name>] [--active-only] [--since <age>] [--fresh] [--limit <n>] [--no-name-merge | --match-name-loose] [--minimal] [--environment <env> | --pairing-code <code>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'project',
      'active-only',
      'since',
      'fresh',
      'limit',
      'no-name-merge',
      'match-name-loose',
      'minimal'
    ],
    booleanFlags: ['active-only', 'fresh', 'no-name-merge', 'match-name-loose', 'minimal'],
    notes: [
      'Discovers the current project across this Orca (local, SSH, WSL) and all paired servers in this profile without blocking on offline or slow hosts.',
      'A local query also shows sessions shared with this runtime by paired clients for the selected project.',
      'By default merges same-named projects using Orca sidebar rules (preserving same-host multi-checkout and group isolation). Pass --no-name-merge for strict projectId matching, or --match-name-loose to merge by name across groups.',
      'Outputs available Peer Mail and read routes, with command templates for the calling shell. Pass --minimal to omit message summaries and read commands.',
      'When targeting a remote host with --environment or --pairing-code, --project is required and local paired servers are not fanned out.'
    ],
    examples: [
      'orca project sessions --json',
      'orca project sessions --active-only --minimal --json',
      'orca project sessions --project github.com/org/repo --since 24h --json'
    ]
  },
  {
    path: ['project', 'sessions-collab', 'list'],
    summary: 'List saved project session sharing permissions on this Orca',
    usage: 'orca project sessions-collab list [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    booleanFlags: [],
    examples: ['orca project sessions-collab list --json']
  }
]
