import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { wrapPosixHookCommand } from '../../agent-hooks/installation/commands/posix-hook-command'
import { createManagedCommandMatcher } from '../../agent-hooks/installation/commands/managed-hook-command-matching'
import {
  isPlainObject,
  readHooksJsonWithRaw
} from '../../agent-hooks/installation/configuration/hooks-json-read'
import {
  readHooksJsonRemoteWithRaw,
  writeHooksJsonRemote
} from '../../agent-hooks/installation/configuration/hooks-json-remote'
import { writeHooksJson } from '../../agent-hooks/installation/configuration/hooks-json-write'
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
  editLoadableHookTrustConfig,
  readHookTrustEntries,
  stripLeadingBom
} from '../../codex/trust/toml/config-toml-trust'
import { traeConfigTomlPath, traeHooksJsonPath } from '../trae-home-paths'
import {
  getTraeManagedCommand,
  getTraeManagedScriptFileName,
  getTraeManagedScriptPath,
  TRAE_HOOK_EVENTS,
  TRAE_POSIX_HOOK_SCRIPT_FILE_NAME
} from './trae-hook-definition'
import { getTraeManagedScript } from './trae-hook-script'
import { applyTraeTrustPlan, planTraeHooks, type TraeHooksPlan } from './trae-hooks-plan'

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
function plannedLocalEdit(files: TraeHookFiles, command: string | null) {
  const snapshot = readHooksJsonWithRaw(files.hooksPath)
  if (!snapshot.config) {
    return null
  }
  const plan = planTraeHooks(snapshot.config.hooks, {
    sourcePath: getExplicitHomeCodexHookSourcePath(files.hooksPath),
    command,
    scriptFileName: files.scriptFileName
  })
  return { config: snapshot.config, plan }
}

function hasTrustEdit(plan: TraeHooksPlan): boolean {
  return plan.removeKeys.length > 0 || plan.moves.length > 0 || plan.trust.length > 0
}

/** Reads whether every Orca entry is present and trusted; untrusted entries never run. */
export function readTraeHookStatusAt(files: TraeHookFiles): AgentHookInstallStatus {
  const edit = plannedLocalEdit(files, files.command)
  if (!edit) {
    return hookStatus(files, 'error', false, 'Could not parse TRAE CLI hooks.json')
  }
  const hooks = isPlainObject(edit.config.hooks) ? edit.config.hooks : {}
  const isManaged = createManagedCommandMatcher(files.scriptFileName)
  const handlers = (eventName: string): unknown[] => {
    const definitions = hooks[eventName]
    return Array.isArray(definitions)
      ? definitions.flatMap((definition: unknown) =>
          isPlainObject(definition) && Array.isArray(definition.hooks) ? definition.hooks : []
        )
      : []
  }
  const managedHooksPresent = Object.keys(hooks).some((eventName) =>
    handlers(eventName).some(
      (hook) => isPlainObject(hook) && typeof hook.command === 'string' && isManaged(hook.command)
    )
  )
  const missingEvents: string[] = TRAE_HOOK_EVENTS.filter(
    (eventName) =>
      !handlers(eventName).some((hook) => isPlainObject(hook) && hook.command === files.command)
  )
  let untrustedCount: number
  try {
    const trust = readHookTrustEntries(files.tomlPath)
    untrustedCount = edit.plan.trust.filter(({ eventName, key, hash }) => {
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

async function editLocalTrust(tomlPath: string, plan: TraeHooksPlan): Promise<void> {
  if (!hasTrustEdit(plan)) {
    return
  }
  // Same queue as workspace-trust grants, which also rewrite traecli.toml.
  await runExclusivelyForCodexTrustConfig(tomlPath, async () => {
    editLoadableHookTrustConfig(tomlPath, plan.trust.length > 0 ? 'seed' : 'skip', (existing) =>
      applyTraeTrustPlan(existing, plan)
    )
  })
}

/** Script first, then hooks.json, then trust, so no step approves a hook whose script is missing. */
export async function installTraeHooksAt(
  files: TraeHookFiles,
  script: string
): Promise<AgentHookInstallStatus> {
  const edit = plannedLocalEdit(files, files.command)
  if (!edit) {
    return hookStatus(files, 'error', false, 'Could not parse TRAE CLI hooks.json')
  }
  writeManagedScript(files.scriptPath, script)
  if (edit.plan.hooksChanged) {
    writeHooksJson(files.hooksPath, { ...edit.config, hooks: edit.plan.hooks })
  }
  try {
    await editLocalTrust(files.tomlPath, edit.plan)
  } catch (error) {
    return hookStatus(
      files,
      'error',
      true,
      `Hooks installed but TRAE CLI trust entries could not be written: ${errorMessage(error)}`
    )
  }
  return readTraeHookStatusAt(files)
}

export async function removeTraeHooksAt(files: TraeHookFiles): Promise<AgentHookInstallStatus> {
  const edit = plannedLocalEdit(files, null)
  if (!edit) {
    return hookStatus(files, 'error', false, 'Could not parse TRAE CLI hooks.json')
  }
  if (edit.plan.hooksChanged) {
    writeHooksJson(files.hooksPath, { ...edit.config, hooks: edit.plan.hooks })
  }
  try {
    await editLocalTrust(files.tomlPath, edit.plan)
  } catch (error) {
    return hookStatus(files, 'error', false, errorMessage(error))
  }
  return readTraeHookStatusAt(files)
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
