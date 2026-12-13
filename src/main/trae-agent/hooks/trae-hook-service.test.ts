import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { wrapPosixHookCommand } from '../../agent-hooks/installation/commands/posix-hook-command'
import { getExplicitHomeCodexHookSourcePath } from '../../codex/trust/identity/codex-trust-identity'
import { readHookTrustEntries } from '../../codex/trust/toml/config-toml-trust'
import { computeTraeHookTrustedHash } from './trae-hook-definition'
import { getTraeManagedScript } from './trae-hook-script'
import {
  installTraeHooksAt,
  readTraeHookStatusAt,
  removeTraeHooksAt,
  type TraeHookFiles
} from './trae-hook-service'
import { takeBackTraeTrust, writeTraeTrust } from './trae-hook-trust-write'
import { planTraeHooks } from './trae-hooks-plan'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function hookFiles(hooks: unknown, toml: string): TraeHookFiles {
  const root = mkdtempSync(join(tmpdir(), 'orca-trae-hooks-'))
  roots.push(root)
  mkdirSync(join(root, 'trae', 'cli'), { recursive: true })
  const scriptPath = join(root, '.orca', 'agent-hooks', 'trae-hook.sh')
  const files = {
    hooksPath: join(root, 'trae', 'cli', 'hooks.json'),
    tomlPath: join(root, 'trae', 'traecli.toml'),
    scriptPath,
    scriptFileName: 'trae-hook.sh',
    command: wrapPosixHookCommand(scriptPath)
  }
  writeFileSync(files.hooksPath, `${JSON.stringify(hooks, null, 2)}\n`)
  writeFileSync(files.tomlPath, toml)
  return files
}

const THIRD_PARTY_HOOKS = {
  hooks: {
    SessionStart: [
      { hooks: [{ type: 'command', command: '/bin/sh /opt/other-tool/relay.sh', timeout: 30 }] }
    ],
    // A group the user keeps empty for later.
    PreToolUse: [{ matcher: 'Bash', hooks: [] }],
    Notification: [{ matcher: '', hooks: [{ type: 'command', command: 'exit 0' }] }]
  }
}

const THIRD_PARTY_TOML = [
  'model = "default"',
  '',
  '[projects."/srv/work"]',
  'trust_level = "trusted"',
  '',
  '[mcp_servers.docs]',
  'command = "docs-mcp"',
  ''
].join('\n')

describe('TRAE hook installer', () => {
  it('hashes hook trust exactly as TRAE CLI 0.221.0 reported it', () => {
    // currentHash values from `hooks/list` against TRAE CLI 0.221.0 (prevalidate hash probe).
    const probe = '/bin/sh /nonexistent/orca-hook.sh'
    expect(computeTraeHookTrustedHash('session_start', { command: probe, timeout: 30 })).toBe(
      'sha256:c6a8f5ce775a3698d9857ebfc3cc3d0d7f1989deca924bbdd0f00c958b4ebdd6'
    )
    expect(computeTraeHookTrustedHash('stop', { command: probe, timeout: 30 })).toBe(
      'sha256:cad1f8c3300c5d8f57eaa0f2caa31272a7926aaf25bd445fee85e746c3f05f37'
    )
    // No timeout written: TRAE hashes its 600s default.
    expect(computeTraeHookTrustedHash('session_start', { command: 'exit 0' })).toBe(
      'sha256:2a6343ebb9d9090fda0f94c8b49bad57f3868bf69e91875b00e47e442dd4e9df'
    )
  })

  it('trusts its own entries and keeps other tools’ entries, empty groups and trust records', async () => {
    const files = hookFiles(THIRD_PARTY_HOOKS, THIRD_PARTY_TOML)
    const originalHooks = readFileSync(files.hooksPath, 'utf8')

    const installed = await installTraeHooksAt(files, getTraeManagedScript('posix'))
    expect(installed.state).toBe('installed')

    const hooks = JSON.parse(readFileSync(files.hooksPath, 'utf8')).hooks
    expect(hooks.SessionStart).toEqual([
      THIRD_PARTY_HOOKS.hooks.SessionStart[0],
      { hooks: [{ type: 'command', command: files.command, timeout: 10 }] }
    ])
    expect(hooks.PreToolUse).toEqual([
      THIRD_PARTY_HOOKS.hooks.PreToolUse[0],
      { hooks: [{ type: 'command', command: files.command, timeout: 10 }] }
    ])
    expect(hooks.Interrupt).toEqual([
      { hooks: [{ type: 'command', command: files.command, timeout: 3 }] }
    ])
    expect(hooks.Notification).toEqual(THIRD_PARTY_HOOKS.hooks.Notification)

    const toml = readFileSync(files.tomlPath, 'utf8')
    expect(toml.startsWith(THIRD_PARTY_TOML)).toBe(true)
    const trust = readHookTrustEntries(files.tomlPath)
    const source = getExplicitHomeCodexHookSourcePath(files.hooksPath)
    expect(trust.get(`${source}:session_start:1:0`)).toEqual({
      trustedHash: computeTraeHookTrustedHash('session_start', {
        command: files.command,
        timeout: 10
      }),
      enabled: true
    })
    expect(trust.get(`${source}:interrupt:0:0`)?.trustedHash).toBe(
      computeTraeHookTrustedHash('interrupt', { command: files.command, timeout: 3 })
    )
    expect(trust.has(`${source}:session_start:0:0`)).toBe(false)

    // Reinstalling an unchanged install rewrites nothing.
    await installTraeHooksAt(files, getTraeManagedScript('posix'))
    expect(readFileSync(files.tomlPath, 'utf8')).toBe(toml)

    const removed = await removeTraeHooksAt(files)
    expect(removed.state).toBe('not_installed')
    expect(readFileSync(files.hooksPath, 'utf8')).toBe(originalHooks)
    expect(readFileSync(files.tomlPath, 'utf8')).toBe(THIRD_PARTY_TOML)
  })

  it('carries another tool’s trust record along when removing Orca’s entry shifts its hook', async () => {
    const files = hookFiles(THIRD_PARTY_HOOKS, THIRD_PARTY_TOML)
    await installTraeHooksAt(files, getTraeManagedScript('posix'))
    const source = getExplicitHomeCodexHookSourcePath(files.hooksPath)
    // Another tool appends its own SessionStart group after Orca's and trusts it at that position.
    const config = JSON.parse(readFileSync(files.hooksPath, 'utf8'))
    const later = { hooks: [{ type: 'command', command: '/bin/sh /opt/later-tool/hook.sh' }] }
    config.hooks.SessionStart.push(later)
    writeFileSync(files.hooksPath, `${JSON.stringify(config, null, 2)}\n`)
    writeFileSync(
      files.tomlPath,
      `${readFileSync(files.tomlPath, 'utf8')}\n[hooks.state.'${source}:session_start:2:0']\ntrusted_hash = "sha256:later"\n`
    )
    expect(readTraeHookStatusAt(files).state).toBe('installed')

    await removeTraeHooksAt(files)

    expect(JSON.parse(readFileSync(files.hooksPath, 'utf8')).hooks.SessionStart).toEqual([
      THIRD_PARTY_HOOKS.hooks.SessionStart[0],
      later
    ])
    const trust = readHookTrustEntries(files.tomlPath)
    expect(trust.get(`${source}:session_start:1:0`)?.trustedHash).toBe('sha256:later')
    expect(trust.has(`${source}:session_start:2:0`)).toBe(false)
  })

  it('publishes no hook when traecli.toml refuses its trust records', async () => {
    // Inline hooks.state cannot take an appended [hooks.state."…"] table without breaking the file.
    const toml = `${THIRD_PARTY_TOML}[hooks]\nstate = { "/srv/other.json:stop:0:0" = { trusted_hash = "sha256:x" } }\n`
    const files = hookFiles(THIRD_PARTY_HOOKS, toml)
    const originalHooks = readFileSync(files.hooksPath, 'utf8')

    const status = await installTraeHooksAt(files, getTraeManagedScript('posix'))

    expect(status).toMatchObject({ state: 'error', managedHooksPresent: false })
    expect(readFileSync(files.hooksPath, 'utf8')).toBe(originalHooks)
    expect(readFileSync(files.tomlPath, 'utf8')).toBe(toml)
  })

  it.skipIf(process.platform === 'win32')(
    'takes its trust records back when hooks.json fails to publish',
    async () => {
      const files = hookFiles(THIRD_PARTY_HOOKS, THIRD_PARTY_TOML)
      // A dangling link reads as absent but cannot be published through.
      rmSync(files.hooksPath)
      symlinkSync(`${files.hooksPath}.missing`, files.hooksPath)

      const status = await installTraeHooksAt(files, getTraeManagedScript('posix'))

      expect(status.state).toBe('error')
      expect(readFileSync(files.tomlPath, 'utf8')).toBe(THIRD_PARTY_TOML)
    }
  )

  it('keeps an approval whose hook another writer published at its slot when the last publish conflicts', () => {
    const files = hookFiles(THIRD_PARTY_HOOKS, THIRD_PARTY_TOML)
    const source = getExplicitHomeCodexHookSourcePath(files.hooksPath)
    const config = JSON.parse(readFileSync(files.hooksPath, 'utf8'))
    const plan = planTraeHooks(config.hooks, {
      sourcePath: source,
      command: files.command,
      scriptFileName: files.scriptFileName
    })
    const written = writeTraeTrust(files.tomlPath, plan)
    // Between Orca's read and its publish, another writer put the same command at SessionStart 1:0
    // and changed an unrelated hook, so Orca's hooks.json write conflicts and takes its trust back.
    config.hooks.SessionStart.push({
      hooks: [{ type: 'command', command: files.command, timeout: 10 }]
    })
    config.hooks.Notification[0].hooks.push({ type: 'command', command: 'echo other' })
    writeFileSync(files.hooksPath, `${JSON.stringify(config, null, 2)}\n`)

    takeBackTraeTrust(files.tomlPath, files.hooksPath, written!)

    const trust = readHookTrustEntries(files.tomlPath)
    expect(trust.get(`${source}:session_start:1:0`)?.trustedHash).toBe(
      computeTraeHookTrustedHash('session_start', { command: files.command, timeout: 10 })
    )
    // Approvals for slots no published hook holds still go back.
    expect(trust.has(`${source}:stop:0:0`)).toBe(false)
    expect(readFileSync(files.tomlPath, 'utf8').startsWith(THIRD_PARTY_TOML)).toBe(true)
  })

  it('clears its trust records on a removal retried after hooks.json already lost its entries', async () => {
    const files = hookFiles(THIRD_PARTY_HOOKS, THIRD_PARTY_TOML)
    const source = getExplicitHomeCodexHookSourcePath(files.hooksPath)
    // The user's own record for the third-party SessionStart hook must survive.
    writeFileSync(
      files.tomlPath,
      `${THIRD_PARTY_TOML}\n[hooks.state."${source}:session_start:0:0"]\nenabled = true\ntrusted_hash = "sha256:user"\n`
    )
    const originalHooks = readFileSync(files.hooksPath, 'utf8')
    const originalToml = readFileSync(files.tomlPath, 'utf8')
    await installTraeHooksAt(files, getTraeManagedScript('posix'))
    // An earlier removal published hooks.json, then failed to write traecli.toml.
    writeFileSync(files.hooksPath, originalHooks)

    await removeTraeHooksAt(files)

    expect(readFileSync(files.tomlPath, 'utf8')).toBe(originalToml)
  })
})
