import { quoteWindowsCmdArgument } from '@orca/process-host/windows-command-line'
import type { AgentStartupShell } from '../../shared/agent-launch/startup/tui-agent-startup-shell'
import { quotePowerShellLiteral } from '../../shared/shell/launch/powershell-native-argument'
import { quotePosixShell } from '../../shared/shell/launch/shell-argument-quoting'
import { resolveWindowsShellStartupFamily } from '../../shared/shell/launch/windows-terminal-shell'

export type CliCommandQuoteTarget = {
  platform: string
  shell?: AgentStartupShell
}

export function resolveLocalWindowsCliShell(
  env: NodeJS.ProcessEnv = process.env
): AgentStartupShell {
  const configured = env.ORCA_TERMINAL_WINDOWS_SHELL ?? env.ORCA_WINDOWS_SHELL
  if (configured?.trim()) {
    return resolveWindowsShellStartupFamily(configured)
  }
  if (env.MSYSTEM) {
    return 'posix'
  }
  // cmd.exe sets PROMPT without a POSIX SHELL; PowerShell launched directly leaves PROMPT unset.
  if (env.PROMPT && !env.SHELL) {
    return 'cmd'
  }
  return 'powershell'
}

export function quoteCliCommandArgumentForTarget(
  value: string,
  target?: CliCommandQuoteTarget
): string {
  if (/^[a-zA-Z0-9._:/@-]+$/.test(value)) {
    return value
  }
  const platform = target?.platform ?? process.platform
  if (platform === 'win32') {
    const shell = target?.shell ?? resolveLocalWindowsCliShell(process.env)
    if (shell === 'cmd') {
      return quoteWindowsCmdArgument(value)
    }
    if (shell === 'posix') {
      return quotePosixShell(value)
    }
    // Why: single quotes keep `$`, backticks and `"` literal in PowerShell,
    // while values with cmd operators keep double quotes.
    return /[$`"\u201C-\u201E]/.test(value) && !/[&|<>^\r\n]/.test(value)
      ? quotePowerShellLiteral(value)
      : `"${value.replace(/"/g, '\\"')}"`
  }
  return quotePosixShell(value)
}

export function quoteCliCommandArgument(value: string): string {
  return quoteCliCommandArgumentForTarget(value)
}
