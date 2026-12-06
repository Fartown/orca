import type {
  ProjectSessionCommandShell,
  ProjectSessionItem,
  ProjectSessionMailRoute,
  ProjectSessionReadRoute,
  ProjectSessionsResult
} from '../../shared/cross-host-project-sessions/types'
import { quotePowerShellLiteral } from '../../shared/shell/launch/powershell-native-argument'
import {
  canonicalizeWindowsShellOverride,
  resolveWindowsShellStartupFamily
} from '../../shared/shell/launch/windows-terminal-shell'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'
import {
  quoteCliCommandArgumentForTarget,
  resolveLocalWindowsCliShell,
  type CliCommandQuoteTarget
} from '../arguments/shell-command-quote'
import { resolveOrchestrationCliExecutable } from '../orchestration/recovery/orchestration-recovery-command'

export type CommandRenderTarget = {
  commandShell: ProjectSessionCommandShell
  executable: string
  quoteTarget?: CliCommandQuoteTarget
}

export function resolveCommandRenderTarget(args: {
  callerExecutionHostId: string
  sshRemotePlatform?: string | null
  wslDistro?: string | null
  platform?: NodeJS.Platform
  env?: Readonly<Record<string, string | undefined>>
}): CommandRenderTarget {
  const env = args.env ?? process.env
  const platform = args.platform ?? process.platform
  const isSsh = args.callerExecutionHostId.startsWith('ssh:')
  const executable = isSsh
    ? 'orca'
    : env.ORCA_CLI_COMMAND?.trim() ||
      (env.ORCA_DEV_CLI_INVOCATION === '1'
        ? 'orca-dev'
        : resolveOrchestrationCliExecutable(env, platform))
  if (args.wslDistro) {
    return {
      commandShell: 'posix',
      executable,
      quoteTarget: { platform: 'linux', shell: 'posix' }
    }
  }
  if (isSsh) {
    const remotePlatform = args.sshRemotePlatform?.trim().toLowerCase()
    if (remotePlatform === 'win32') {
      const explicitShell = env.ORCA_CLI_SHELL?.trim()
        .replaceAll('\\', '/')
        .split('/')
        .pop()
        ?.toLowerCase()
      const canonicalShell =
        explicitShell &&
        canonicalizeWindowsShellOverride(
          ['posix', 'sh', 'zsh'].includes(explicitShell) ? 'bash' : explicitShell
        )
      if (!canonicalShell) {
        return { commandShell: 'unknown_win32', executable }
      }
      const family = resolveWindowsShellStartupFamily(canonicalShell)
      return {
        commandShell: family,
        executable,
        quoteTarget: { platform: 'win32', shell: family }
      }
    }
    if (remotePlatform !== 'linux' && remotePlatform !== 'darwin') {
      return { commandShell: 'unknown', executable }
    }
    return {
      commandShell: 'posix',
      executable,
      quoteTarget: { platform: remotePlatform, shell: 'posix' }
    }
  }
  if (platform === 'win32') {
    const shell = resolveLocalWindowsCliShell(env)
    return {
      commandShell: shell,
      executable,
      quoteTarget: { platform: 'win32', shell }
    }
  }
  return {
    commandShell: 'posix',
    executable,
    quoteTarget: { platform, shell: 'posix' }
  }
}

export function quoteProjectSessionArgument(
  value: string,
  target: CommandRenderTarget
): string | null {
  if (/^[a-zA-Z0-9._:/-][a-zA-Z0-9._:/@-]*$/.test(value)) {
    return value
  }
  if (!target.quoteTarget) {
    return null
  }
  if (target.commandShell === 'powershell') {
    return quotePowerShellLiteral(value)
  }
  return quoteCliCommandArgumentForTarget(value, target.quoteTarget)
}

export function renderProjectSessionExecutable(target: CommandRenderTarget): string | null {
  const executable = quoteProjectSessionArgument(target.executable, target)
  return executable && target.commandShell === 'powershell' && executable !== target.executable
    ? `& ${executable}`
    : executable
}

export function renderMailCommand(
  route: ProjectSessionMailRoute | null,
  target: CommandRenderTarget
): string | null {
  if (!route || route.kind === 'unsaved_remote') {
    return null
  }
  const executable = renderProjectSessionExecutable(target)
  const recipient = quoteProjectSessionArgument(route.to, target)
  if (!executable || !recipient) {
    return null
  }
  const parts = [executable, 'orchestration', 'send']
  if (route.kind === 'local') {
    if (route.environment) {
      parts.push('--environment', route.environment)
    }
  } else {
    const pairedTarget = quoteProjectSessionArgument(
      route.kind === 'paired_server' ? route.on : route.onClient,
      target
    )
    if (!pairedTarget) {
      return null
    }
    parts.push(route.kind === 'paired_server' ? '--on' : '--on-client', pairedTarget)
  }
  parts.push('--to', recipient)
  parts.push(
    '--subject',
    quoteProjectSessionArgument('<subject>', target) ?? '"<subject>"',
    '--body',
    quoteProjectSessionArgument('<message>', target) ?? '"<message>"'
  )
  return parts.join(' ')
}

export function renderReadCommand(
  route: ProjectSessionReadRoute | null,
  target: CommandRenderTarget
): string | null {
  if (!route) {
    return null
  }
  const executable = renderProjectSessionExecutable(target)
  const session = quoteProjectSessionArgument(
    route.kind === 'terminal' ? route.terminal : route.id,
    target
  )
  const environment = route.environment
    ? quoteProjectSessionArgument(route.environment, target)
    : null
  if (!executable || !session || (route.environment && !environment)) {
    return null
  }
  return [
    executable,
    route.kind,
    'read',
    ...(environment ? ['--environment', environment] : []),
    route.kind === 'terminal' ? '--terminal' : '--id',
    session,
    '--limit',
    String(route.limit),
    '--json'
  ].join(' ')
}

export function attachRenderedCommands(
  result: ProjectSessionsResult,
  target: CommandRenderTarget
): ProjectSessionsResult {
  return {
    ...result,
    sessions: result.sessions.map((session): ProjectSessionItem => ({
      ...session,
      commandShell: target.commandShell,
      mailCommand: renderMailCommand(session.mailRoute, target),
      readCommand: renderReadCommand(session.readRoute, target)
    }))
  }
}

export function formatProjectSessionsText(result: ProjectSessionsResult): string {
  const lines: string[] = []
  lines.push(
    `Project: ${result.project.displayName} (${result.project.projectSelector}) [merge=${result.project.mergeMode}]`
  )
  lines.push(`Hosts (${result.hosts.length}):`)
  for (const host of result.hosts) {
    const flags: string[] = [host.matchSource, host.freshness]
    if (host.truncated) {
      flags.push('truncated')
    }
    if (host.durationMs !== undefined) {
      flags.push(`${host.durationMs}ms`)
    }
    if (host.lastSeenAt !== undefined) {
      flags.push(`last seen ${new Date(host.lastSeenAt).toISOString()}`)
    }
    const hostId = host.hostId.startsWith('client:')
      ? escapeTerminalControlCharacters(host.hostId, true)
      : host.hostId
    lines.push(
      `  - ${host.hostLabel} [${hostId}] (${flags.join(', ')}) worktrees=${host.worktreeCount} sessions=${host.sessionCount}`
    )
    for (const path of host.repoPaths) {
      lines.push(`      repo: ${path}`)
    }
    for (const worktree of host.worktrees) {
      lines.push(`      worktree: ${worktree.path}`)
    }
  }

  lines.push(`Sessions (${result.sessions.length}):`)
  if (result.sessions.length === 0) {
    lines.push('  (none)')
  } else {
    for (const s of result.sessions) {
      const selfTag = s.isSelf ? ' [self]' : ''
      const title = s.conversationName ?? s.taskTitle ?? s.branch ?? s.worktreeId ?? 'session'
      const heading = `${s.hostLabel} (${s.hostId})${selfTag} | ${title} | address=${s.address ?? 'none'}`
      lines.push(
        `  - [${s.state}] ${s.hostId.startsWith('client:') ? escapeTerminalControlCharacters(heading, true) : heading} | liveness=${s.livenessEvidence}`
      )
      if (s.prompt) {
        lines.push(`      prompt: ${s.prompt}`)
      }
      if (s.lastAssistantMessage) {
        lines.push(`      last:   ${s.lastAssistantMessage}`)
      }
      if (s.mailCommand) {
        const shellNote = s.commandShell.startsWith('unknown') ? ` (shell=${s.commandShell})` : ''
        lines.push(`      mail${shellNote}: ${s.mailCommand}`)
      } else if (s.unreachableReason) {
        lines.push(`      mail: unavailable (${s.unreachableReason})`)
      } else if (s.mailRoute) {
        lines.push(`      mail: quote the route arguments for your shell (${s.commandShell})`)
      }
      if (s.readCommand) {
        lines.push(`      read: ${s.readCommand}`)
      }
    }
  }

  if (result.unreachableHosts.length > 0) {
    lines.push(`Unreachable hosts (${result.unreachableHosts.length}):`)
    for (const host of result.unreachableHosts) {
      const hostId = host.hostId.startsWith('client:')
        ? escapeTerminalControlCharacters(host.hostId, true)
        : host.hostId
      const lastSeen =
        host.lastSeenAt === undefined
          ? ''
          : ` (last seen ${new Date(host.lastSeenAt).toISOString()})`
      lines.push(`  - ${host.hostLabel} [${hostId}] (${host.reason}): ${host.message}${lastSeen}`)
    }
  }
  if (result.partial) {
    lines.push('Warning: partial results returned (some hosts were unreachable or truncated).')
  }
  return lines.join('\n')
}
