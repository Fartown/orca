import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { wrapPosixHookCommand } from '../../agent-hooks/installation/commands/posix-hook-command'
import { createManagedCommandMatcher } from '../../agent-hooks/installation/commands/managed-hook-command-matching'
import { readHooksJsonWithRaw } from '../../agent-hooks/installation/configuration/hooks-json-read'
import {
  readHooksJsonRemoteWithRaw,
  writeHooksJsonRemote
} from '../../agent-hooks/installation/configuration/hooks-json-remote'
import { writeHooksJsonAsync } from '../../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  readTextFileRemote,
  writeTextFileRemoteAtomic
} from '../../agent-hooks/installation/remote/hook-text-files-remote'
import { refreshManagedScriptIfPresent } from '../../agent-hooks/installation/scripts/managed-hook-script-refresh'
import { writeManagedScript } from '../../agent-hooks/installation/scripts/managed-hook-script-write'
import { writeManagedScriptRemote } from '../../agent-hooks/installation/scripts/managed-script-write-remote'
import { getExplicitHomeCodexHookSourcePath } from '../../codex/trust/identity/codex-trust-identity'
import { runExclusivelyForCodexTrustConfig } from '../../codex/trust/toml/codex-trust-config-mutation-queue'
import {
  assertLoadableHookTrustConfig,
  readHookTrustEntries,
  stripLeadingBom
} from '../../codex/trust/toml/config-toml-trust'
import { ConcurrentFileEditError } from '../../filesystem/concurrent-file-edit-guard'
import { traeConfigTomlPath, traeHooksJsonPath } from '../trae-home-paths'
import {
  getTraeManagedCommand,
  getTraeManagedScriptFileName,
  getTraeManagedScriptPath,
  TRAE_HOOK_EVENTS,
  TRAE_POSIX_HOOK_SCRIPT_FILE_NAME
} from './trae-hook-definition'
import { getTraeManagedScript } from './trae-hook-script'
import { takeBackTraeTrust, writeTraeTrust } from './trae-hook-trust-write'
import { applyTraeTrustPlan, planTraeHooks, type TraeHooksPlan } from './trae-hooks-plan'
import { isPlainRecord } from '../../../shared/validation/plain-record'

/** Where one host's TRAE CLI reads hooks and their trust, and the script and command Orca owns. */
export type TraeHookFiles = {
  hooksPath: string
  tomlPath: string
  scriptPath: string
  scriptFileName: string
  command: string
}

const PUBLISH_ATTEMPTS = 3

function hookStatus(
  files: Pick<TraeHookFiles, 'hooksPath' | 'tomlPath'>,
  state: AgentHookInstallState,
  managedHooksPresent: boolean,
  detail: string | null
): AgentHookInstallStatus {
  return {
    agent: 'trae',
    state,
    configPath: files.hooksPath,
    ...(managedHooksPresent ? { additionalConfigPaths: [files.tomlPath] } : {}),
    managedHooksPresent,
    detail
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function localHookFiles(): TraeHookFiles {
  const scriptPath = getTraeManagedScriptPath()
  return {
    hooksPath: traeHooksJsonPath(),
    tomlPath: traeConfigTomlPath(),
    scriptPath,
    scriptFileName: getTraeManagedScriptFileName(),
    command: getTraeManagedCommand(scriptPath)
  }
}

// TRAE keys trust by its home resolved through symlinks (macOS /var is /private/var).
function planLocal(files: TraeHookFiles, currentHooks: unknown, remove: boolean): TraeHooksPlan {
  return planTraeHooks(currentHooks, {
    sourcePath: getExplicitHomeCodexHookSourcePath(files.hooksPath),
    command: files.command,
    scriptFileName: files.scriptFileName,
    remove
  })
}

/** Reads whether every Orca entry is present and trusted; untrusted entries never run. */
export function readTraeHookStatusAt(files: TraeHookFiles): AgentHookInstallStatus {
  const { config } = readHooksJsonWithRaw(files.hooksPath)
  if (!config) {
    return hookStatus(files, 'error', false, 'Could not parse TRAE CLI hooks.json')
  }
  const plan = planLocal(files, config.hooks, false)
  const hooks = isPlainRecord(config.hooks) ? config.hooks : {}
  const isManaged = createManagedCommandMatcher(files.scriptFileName)
  const handlers = (eventName: string): unknown[] => {
    const definitions = hooks[eventName]
    return Array.isArray(definitions)
      ? definitions.flatMap((definition: unknown) =>
          isPlainRecord(definition) && Array.isArray(definition.hooks) ? definition.hooks : []
        )
      : []
  }
  const managedHooksPresent = Object.keys(hooks).some((eventName) =>
    handlers(eventName).some(
      (hook) => isPlainRecord(hook) && typeof hook.command === 'string' && isManaged(hook.command)
    )
  )
  const missingEvents: string[] = TRAE_HOOK_EVENTS.filter(
    (eventName) =>
      !handlers(eventName).some((hook) => isPlainRecord(hook) && hook.command === files.command)
  )
  let untrustedCount: number
  try {
    const trust = readHookTrustEntries(files.tomlPath)
    untrustedCount = plan.trust.filter(({ eventName, key, hash }) => {
      const state = trust.get(key)
      return (
        !missingEvents.includes(eventName) &&
        (state?.trustedHash !== hash || state.enabled === false)
      )
    }).length
  } catch (error) {
    return hookStatus(files, 'error', managedHooksPresent, errorMessage(error))
  }
  if (!managedHooksPresent) {
    return hookStatus(files, 'not_installed', false, null)
  }
  const problems = [
    ...(missingEvents.length > 0
      ? [`Managed hook missing for events: ${missingEvents.join(', ')}`]
      : []),
    ...(untrustedCount > 0 ? [`TRAE CLI has not trusted ${untrustedCount} of Orca's hooks`] : [])
  ]
  return problems.length === 0
    ? hookStatus(files, 'installed', true, null)
    : hookStatus(files, 'partial', true, problems.join('; '))
}

/**
 * Installs as Codex does: trust before hooks.json, so a published hook is already trusted and a
 * hooks.json that fails to publish takes its trust back. Removes in Codex's opt-out order: hooks.json
 * first, since a record without its hook is inert while a hook without trust blocks TRAE's input.
 * A save landing between Orca's read and its write is kept and the edit is redone on it.
 */
async function editLocalHooks(files: TraeHookFiles, script: string | null): Promise<boolean> {
  // Same queue as workspace-trust grants, which also rewrite traecli.toml.
  return runExclusivelyForCodexTrustConfig(files.tomlPath, async () => {
    for (let attempt = 1; ; attempt++) {
      const { raw, config } = readHooksJsonWithRaw(files.hooksPath)
      if (!config) {
        return false
      }
      const plan = planLocal(files, config.hooks, script === null)
      const writeHooks = async (): Promise<void> => {
        if (plan.hooksChanged) {
          await writeHooksJsonAsync(
            files.hooksPath,
            { ...config, hooks: plan.hooks },
            { expectedRaw: raw }
          )
        }
      }
      try {
        if (script === null) {
          await writeHooks()
          writeTraeTrust(files.tomlPath, plan)
          return true
        }
        if (attempt === 1) {
          writeManagedScript(files.scriptPath, script)
        }
        const written = writeTraeTrust(files.tomlPath, plan)
        try {
          await writeHooks()
        } catch (error) {
          if (written) {
            takeBackTraeTrust(files.tomlPath, files.hooksPath, written)
          }
          throw error
        }
        return true
      } catch (error) {
        if (!(error instanceof ConcurrentFileEditError) || attempt >= PUBLISH_ATTEMPTS) {
          throw error
        }
      }
    }
  })
}

async function publishLocal(
  files: TraeHookFiles,
  script: string | null
): Promise<AgentHookInstallStatus> {
  try {
    if (!(await editLocalHooks(files, script))) {
      return hookStatus(files, 'error', false, 'Could not parse TRAE CLI hooks.json')
    }
  } catch (error) {
    const present = readTraeHookStatusAt(files).managedHooksPresent
    return hookStatus(files, 'error', present, errorMessage(error))
  }
  return readTraeHookStatusAt(files)
}

export function installTraeHooksAt(
  files: TraeHookFiles,
  script: string
): Promise<AgentHookInstallStatus> {
  return publishLocal(files, script)
}

export function removeTraeHooksAt(files: TraeHookFiles): Promise<AgentHookInstallStatus> {
  return publishLocal(files, null)
}

/** SSH hosts run the POSIX script from the remote home; every write is redone on a concurrent save. */
export async function installTraeHooksRemote(
  sftp: SFTPWrapper,
  remoteHome: string
): Promise<AgentHookInstallStatus> {
  const home = remoteHome.replace(/\/$/, '')
  const scriptPath = `${home}/.orca/agent-hooks/${TRAE_POSIX_HOOK_SCRIPT_FILE_NAME}`
  const files = {
    hooksPath: `${home}/.trae/cli/hooks.json`,
    tomlPath: `${home}/.trae/traecli.toml`
  }
  try {
    await writeManagedScriptRemote(sftp, scriptPath, getTraeManagedScript('posix'))
    let plan: TraeHooksPlan | null = null
    for (let attempt = 0; attempt < PUBLISH_ATTEMPTS && !plan; attempt++) {
      const snapshot = await readHooksJsonRemoteWithRaw(sftp, files.hooksPath)
      if (!snapshot.config) {
        return hookStatus(files, 'error', false, 'Could not parse remote TRAE CLI hooks.json')
      }
      const next = planTraeHooks(snapshot.config.hooks, {
        sourcePath: files.hooksPath,
        command: wrapPosixHookCommand(scriptPath),
        scriptFileName: TRAE_POSIX_HOOK_SCRIPT_FILE_NAME
      })
      if (
        !next.hooksChanged ||
        (await writeHooksJsonRemote(
          sftp,
          files.hooksPath,
          { ...snapshot.config, hooks: next.hooks },
          { computedFrom: snapshot.raw }
        ))
      ) {
        plan = next
      }
    }
    if (!plan) {
      throw new Error(`${files.hooksPath} kept changing while Orca updated it`)
    }
    for (let attempt = 0; ; attempt++) {
      const raw = await readTextFileRemote(sftp, files.tomlPath)
      const existing = stripLeadingBom(raw ?? '')
      const updated = applyTraeTrustPlan(existing, plan)
      if (updated === existing) {
        break
      }
      assertLoadableHookTrustConfig(files.tomlPath, existing, updated)
      if (await writeTextFileRemoteAtomic(sftp, files.tomlPath, updated, { computedFrom: raw })) {
        break
      }
      if (attempt === PUBLISH_ATTEMPTS - 1) {
        throw new Error(`${files.tomlPath} kept changing while Orca updated it`)
      }
    }
    return plan.skippedEvents.length > 0
      ? hookStatus(
          files,
          'partial',
          true,
          `Managed hook missing for events: ${plan.skippedEvents.join(', ')}`
        )
      : hookStatus(files, 'installed', true, null)
  } catch (error) {
    return hookStatus(files, 'error', false, errorMessage(error))
  }
}

export class TraeHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getTraeManagedScriptPath(), getTraeManagedScript())
  }

  getStatus(): AgentHookInstallStatus {
    return readTraeHookStatusAt(localHookFiles())
  }

  install(): Promise<AgentHookInstallStatus> {
    return installTraeHooksAt(localHookFiles(), getTraeManagedScript())
  }

  installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    return installTraeHooksRemote(sftp, remoteHome)
  }

  remove(): Promise<AgentHookInstallStatus> {
    return removeTraeHooksAt(localHookFiles())
  }
}

export const traeHookService = new TraeHookService()
