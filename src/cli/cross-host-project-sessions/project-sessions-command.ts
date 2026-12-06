import { resolveRealPathSync } from '../../shared/file-access/real-path-sync'
import {
  getRepoExecutionHostId,
  parseExecutionHostId
} from '../../shared/execution-host/execution-host'
import {
  ProjectEquivalenceError,
  resolveCrossHostProjectEquivalence
} from '../../shared/cross-host-project-sessions/project-equivalence'
import { buildProjectSessionsResult } from '../../shared/cross-host-project-sessions/session-routing'
import type {
  CallerIdentityContext,
  ProjectSessionsMergeMode
} from '../../shared/cross-host-project-sessions/types'
import { getOptionalStringFlag } from '../arguments/flags'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { isLocalEnvironmentSelector } from '../hosts/local-environment-selector'
import { getWslCallerDistro } from '../hosts/wsl-caller-distro'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import {
  getCallerExecutionHostId,
  getCallerWorkspaceIds
} from '../workspace-selection/caller-host-worktree-selection'
import {
  getOptionalDurationFlag,
  WORKTREE_PS_SINCE_READ_LIMIT
} from '../workspaces/worktree-ps-recent'
import {
  collectRelevantDisconnectedSshHosts,
  fetchCrossHostProjectSessions
} from './project-sessions-fetcher'
import {
  attachRenderedCommands,
  formatProjectSessionsText,
  quoteProjectSessionArgument,
  renderProjectSessionExecutable,
  resolveCommandRenderTarget,
  type CommandRenderTarget
} from './project-sessions-format'
import { listProjectSessionSharing } from './project-sessions-collab-command'
import { appendPairedClientSessions } from './project-sessions-paired-clients'

const MIN_LIMIT = 1
const MAX_LIMIT = 10_000

function parseLimitFlag(flags: Map<string, string | boolean>): number {
  const raw = flags.get('limit')
  if (raw === undefined) {
    return WORKTREE_PS_SINCE_READ_LIMIT
  }
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}.`
    )
  }
  const parsed = Number.parseInt(raw.trim(), 10)
  if (!Number.isFinite(parsed) || parsed < MIN_LIMIT || parsed > MAX_LIMIT) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}.`
    )
  }
  return parsed
}

function parseMergeMode(flags: Map<string, string | boolean>): ProjectSessionsMergeMode {
  const noNameMerge = flags.get('no-name-merge') === true
  const looseName = flags.get('match-name-loose') === true
  if (noNameMerge && looseName) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--no-name-merge and --match-name-loose cannot be used together.'
    )
  }
  if (noNameMerge) {
    return 'strict_project_id'
  }
  if (looseName) {
    return 'loose_name'
  }
  return 'default'
}

function renderProjectSelectionError(
  error: ProjectEquivalenceError,
  target: CommandRenderTarget,
  mergeMode: ProjectSessionsMergeMode,
  environment: string | null,
  needsPairingCode: boolean,
  minimal: boolean,
  json: boolean
): RuntimeClientError {
  if (error.code !== 'ambiguous_project' || !error.data?.candidates) {
    return new RuntimeClientError(error.code, error.message, error.data)
  }
  const executable = renderProjectSessionExecutable(target)
  const quotedEnvironment =
    environment === null ? null : quoteProjectSessionArgument(environment, target)
  const mergeFlag =
    mergeMode === 'strict_project_id'
      ? '--no-name-merge'
      : mergeMode === 'loose_name'
        ? '--match-name-loose'
        : null
  const nextSteps = error.data.candidates.map(({ projectSelector, displayName }) => {
    const selector = quoteProjectSessionArgument(projectSelector, target)
    if (
      !executable ||
      !selector ||
      needsPairingCode ||
      (environment !== null && !quotedEnvironment)
    ) {
      return `Rerun the same query with --project set to ${JSON.stringify(projectSelector)} (${displayName}).`
    }
    return [
      executable,
      'project sessions',
      quotedEnvironment && `--environment ${quotedEnvironment}`,
      mergeFlag,
      minimal && '--minimal',
      json && '--json',
      `--project ${selector}`
    ]
      .filter(Boolean)
      .join(' ')
  })
  return new RuntimeClientError(error.code, error.message, { ...error.data, nextSteps })
}

export async function runProjectSessionsCommand(ctx: HandlerContext): Promise<void> {
  const projectSelector = getOptionalStringFlag(ctx.flags, 'project')
  const mergeMode = parseMergeMode(ctx.flags)
  const activeOnly = ctx.flags.get('active-only') === true
  const fresh = ctx.flags.get('fresh') === true
  const minimal = ctx.flags.get('minimal') === true
  const limit = parseLimitFlag(ctx.flags)
  const sinceDurationMs = getOptionalDurationFlag(ctx.flags, 'since')

  if (ctx.client.isRemote && !projectSelector) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Targeting a remote runtime with --environment or --pairing-code requires --project <selector|id|name> because local cwd cannot match remote paths.',
      {
        nextSteps: [
          'Run `orca project list --environment <env> --json` to find the project, then pass `--project <id|name>`.'
        ]
      }
    )
  }

  const fetched = await fetchCrossHostProjectSessions({
    client: ctx.client,
    limit,
    fresh
  })

  const callerHost = getCallerExecutionHostId(process.env)
  const bridgeHost = parseExecutionHostId(process.env.ORCA_CLI_EXECUTION_HOST)
  const callerExecutionHostId =
    callerHost === 'local' && bridgeHost?.kind === 'ssh' ? bridgeHost.id : callerHost
  const wslDistro = getWslCallerDistro(ctx.cwd)
  const caller: CallerIdentityContext = {
    cwd: ctx.cwd,
    isRemote: ctx.client.isRemote,
    localEnvironmentExplicit:
      !ctx.client.isRemote && isLocalEnvironmentSelector(ctx.flags.get('environment')),
    callerExecutionHostId,
    callerWorkspaceIds: getCallerWorkspaceIds(process.env),
    wslDistro,
    terminalHandle: process.env.ORCA_TERMINAL_HANDLE ?? null,
    agentSessionId: process.env.ORCA_AGENT_SESSION_ID ?? null,
    paneKey: process.env.ORCA_PANE_KEY ?? null
  }
  const callerSshTarget = callerExecutionHostId.startsWith('ssh:')
    ? fetched.sshTargets.find((t) => `ssh:${t.id}` === callerExecutionHostId)
    : undefined
  const renderTarget = resolveCommandRenderTarget({
    callerExecutionHostId,
    sshRemotePlatform: callerSshTarget?.remotePlatform ?? null,
    wslDistro
  })

  let selection
  try {
    selection = resolveCrossHostProjectEquivalence({
      snapshots: fetched.snapshots,
      sshTargets: fetched.sshTargets,
      pairedEnvironments: fetched.pairedEnvironments,
      caller,
      projectSelector: projectSelector ?? null,
      mergeMode,
      resolveRealPath: resolveRealPathSync
    })
  } catch (error) {
    if (error instanceof ProjectEquivalenceError) {
      const environment = ctx.client.isRemote
        ? (fetched.snapshots[0]?.environmentId ?? null)
        : caller.localEnvironmentExplicit
          ? 'local'
          : null
      throw renderProjectSelectionError(
        error,
        renderTarget,
        mergeMode,
        environment,
        ctx.client.isRemote && environment === null,
        minimal,
        ctx.json
      )
    }
    throw error
  }

  const primary = fetched.snapshots[0]
  const matchedHostIds = new Set<string>([
    ...selection.matchedRepos.map((m) => m.entry.effectiveHostId),
    ...selection.matchedRepos.map((m) => m.entry.rawHostId),
    ...selection.matchedRepos
      .filter(({ entry }) => entry.endpointHostId === primary?.endpointHostId)
      .map(({ entry }) => getRepoExecutionHostId(entry.repo))
  ])
  const reachableHostIds = new Set<string>(fetched.snapshots.map((s) => s.endpointHostId))

  const disconnectedSshHosts = collectRelevantDisconnectedSshHosts({
    sshTargets: fetched.sshTargets,
    primaryRepos: primary?.repos ?? [],
    matchedHostIds,
    foldedToHostId: selection.fold.foldedToHostId,
    reachableHostIds
  })

  const sinceAfterMs = sinceDurationMs !== undefined ? fetched.fetchedAt - sinceDurationMs : null
  const options = {
    projectSelector: projectSelector ?? null,
    mergeMode,
    activeOnly,
    sinceAfterMs,
    minimal
  }

  const baseResult = buildProjectSessionsResult({
    selection,
    caller,
    options,
    pairedEnvironments: fetched.pairedEnvironments,
    sshTargets: fetched.sshTargets,
    unreachableHosts: [...fetched.unreachableHosts, ...disconnectedSshHosts],
    truncatedEndpointIds: new Set(
      fetched.snapshots
        .filter((snapshot) => snapshot.truncated)
        .map(({ endpointHostId }) => endpointHostId)
    ),
    commandShell: renderTarget.commandShell,
    fetchedAt: fetched.fetchedAt
  })

  await appendPairedClientSessions({
    client: ctx.client,
    selection,
    options,
    result: baseResult,
    deadlineMs: fetched.primaryDeadlineMs,
    commandShell: renderTarget.commandShell
  })
  const finalResult = attachRenderedCommands(baseResult, renderTarget)
  printResult(
    {
      id: 'local',
      ok: true,
      result: finalResult,
      _meta: { runtimeId: 'local' }
    },
    ctx.json,
    formatProjectSessionsText
  )
}

export const PROJECT_SESSIONS_CLI_HANDLERS: Record<string, CommandHandler> = {
  'project sessions-collab list': listProjectSessionSharing,
  'project sessions': runProjectSessionsCommand
}
