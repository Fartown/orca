import { describe, expect, it } from 'vitest'
import { selectSafePairedServerArg } from '../../shared/cross-host-project-sessions/paired-server-selector'
import { resolveEnvironmentFromStore } from '../../shared/remote-runtime/host-store/runtime-environment-selection'
import { parseArgs, validateCommandAndFlags } from '../arguments/args'
import { isLocalEnvironmentSelector } from '../hosts/local-environment-selector'
import { PROJECT_SESSIONS_COMMAND_SPECS } from './project-sessions-command-spec'
import {
  quoteProjectSessionArgument,
  renderMailCommand,
  renderReadCommand,
  resolveCommandRenderTarget
} from './project-sessions-format'

describe('project-sessions-format CLI parsing & cross-shell rendering', () => {
  it('round-trips selected paired server args through real CLI parseArgs, isLocalEnvironmentSelector, and resolveEnvironmentFromStore', () => {
    const envs = [
      { id: 'env-a', name: 'dbox-1' },
      { id: 'env-b', name: 'env-a' },
      { id: 'env-c', name: '--blue' },
      { id: 'env-d', name: 'Local' },
      { id: 'env-e', name: 'Alpha' },
      { id: 'env-f', name: 'alpha' },
      { id: 'env-g', name: 'box%COMPUTERNAME%' },
      { id: 'env-h', name: 'box$HOME&test' },
      { id: 'env-i', name: 'box!NAME!' },
      { id: 'env-j', name: '@splat' }
    ]

    for (const env of envs) {
      const selected = selectSafePairedServerArg(envs, env)
      const sendParsed = parseArgs(['orchestration', 'send', '--on', selected, '--to', 'term_1'])
      const readParsed = parseArgs([
        'terminal',
        'read',
        '--environment',
        selected,
        '--terminal',
        'term_1'
      ])
      expect(sendParsed.flags.get('on')).toBe(selected)
      expect(readParsed.flags.get('environment')).toBe(selected)
      expect(isLocalEnvironmentSelector(selected)).toBe(false)
      expect(resolveEnvironmentFromStore({ environments: envs }, selected).id).toBe(env.id)
    }
    expect(envs.slice(6).map((env) => selectSafePairedServerArg(envs, env))).toEqual([
      'env-g',
      'env-h',
      'env-i',
      'env-j'
    ])
  })

  it('renders Windows SSH unknown shell with inline safe placeholders (never --body-file) and respects WSL/cmd/powershell', () => {
    const unknownWin32 = resolveCommandRenderTarget({
      callerExecutionHostId: 'ssh:win-box',
      sshRemotePlatform: 'win32',
      env: {}
    })
    expect(unknownWin32.commandShell).toBe('unknown_win32')

    const explicitCmd = resolveCommandRenderTarget({
      callerExecutionHostId: 'ssh:win-box',
      sshRemotePlatform: 'win32',
      env: { ORCA_CLI_SHELL: 'cmd' }
    })
    expect(explicitCmd.commandShell).toBe('cmd')

    const explicitPwsh = resolveCommandRenderTarget({
      callerExecutionHostId: 'ssh:win-box',
      sshRemotePlatform: 'win32',
      env: { ORCA_CLI_SHELL: 'powershell' }
    })
    expect(explicitPwsh.commandShell).toBe('powershell')

    const wslTarget = resolveCommandRenderTarget({
      callerExecutionHostId: 'local',
      wslDistro: 'Ubuntu-24.04',
      platform: 'win32'
    })
    expect(wslTarget.commandShell).toBe('posix')
    expect(wslTarget.quoteTarget).toEqual({ platform: 'linux', shell: 'posix' })

    const unknownPlatform = resolveCommandRenderTarget({ callerExecutionHostId: 'ssh:any-box' })
    expect(unknownPlatform.commandShell).toBe('unknown')
    for (const target of [unknownWin32, unknownPlatform]) {
      const route = {
        kind: 'paired_server' as const,
        on: 'Dbox',
        environmentId: 'env-1',
        to: 'term_abc'
      }
      expect(renderMailCommand(route, target)).toBe(
        'orca orchestration send --on Dbox --to term_abc --subject "<subject>" --body "<message>"'
      )
      expect(renderMailCommand({ ...route, on: 'box%COMPUTERNAME%' }, target)).toBeNull()
      expect(quoteProjectSessionArgument('@splat', target)).toBeNull()
    }
  })

  it('preserves the explicit local target and Linux executable in copied commands', () => {
    const target = resolveCommandRenderTarget({
      callerExecutionHostId: 'local',
      platform: 'linux',
      env: { ORCA_ENVIRONMENT: 'remote' }
    })
    expect(
      renderReadCommand(
        { kind: 'terminal', terminal: 'term_abc', limit: 80, environment: 'local' },
        target
      )
    ).toBe('orca-ide terminal read --environment local --terminal term_abc --limit 80 --json')
    expect(renderMailCommand({ kind: 'local', to: 'term_abc', environment: 'local' }, target)).toBe(
      "orca-ide orchestration send --environment local --to term_abc --subject '<subject>' --body '<message>'"
    )
    const devTarget = resolveCommandRenderTarget({
      callerExecutionHostId: 'local',
      platform: 'linux',
      env: { ORCA_DEV_CLI_INVOCATION: '1' }
    })
    expect(
      renderReadCommand({ kind: 'agent', id: 'self', limit: 80, environment: 'local' }, devTarget)
    ).toBe('orca-dev agent read --environment local --id self --limit 80 --json')
  })

  it('rejects arguments attached to discovery switches through the CLI validator', () => {
    const specs = PROJECT_SESSIONS_COMMAND_SPECS
    for (const flag of ['active-only', 'fresh', 'no-name-merge', 'match-name-loose', 'minimal']) {
      const command = parseArgs(
        ['project', 'sessions', `--${flag}=true`],
        [['project', 'sessions']],
        specs
      )
      expect(() => validateCommandAndFlags(specs, command)).toThrow(
        `--${flag} does not take a value.`
      )
    }
  })
})
