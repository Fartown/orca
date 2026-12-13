import { createHash } from 'node:crypto'
import { wrapPosixHookCommand } from '../../agent-hooks/installation/commands/posix-hook-command'
import {
  MANAGED_HOOK_TIMEOUT_SECONDS,
  type HookCommandConfig
} from '../../agent-hooks/installation/configuration/hook-config-schema'
import { getSharedManagedScriptPath } from '../../agent-hooks/installation/scripts/managed-hook-script-path'
import { buildCodexHookCommand } from '../../codex/hooks/definitions/codex-hook-command-form'

// The Codex parser Orca reuses reads exactly these events; TRAE CLI 0.221.0's schema declares them all.
export const TRAE_HOOK_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PermissionRequest',
  'PostToolUse',
  'SubagentStart',
  'SubagentStop',
  'Stop',
  'Interrupt'
] as const

export type TraeHookEvent = (typeof TRAE_HOOK_EVENTS)[number]

export const TRAE_POSIX_HOOK_SCRIPT_FILE_NAME = 'trae-hook.sh'

export function getTraeManagedScriptFileName(): string {
  return process.platform === 'win32' ? 'trae-hook.cmd' : TRAE_POSIX_HOOK_SCRIPT_FILE_NAME
}

export function getTraeManagedScriptPath(): string {
  return getSharedManagedScriptPath(getTraeManagedScriptFileName())
}

/** The command a TRAE hook entry runs; trust hashes cover these bytes, so keep them stable. */
export function getTraeManagedCommand(scriptPath: string): string {
  return process.platform === 'win32'
    ? buildCodexHookCommand(scriptPath, 'win32')
    : wrapPosixHookCommand(scriptPath)
}

/** Trust keys spell events in snake_case (`SessionStart` → `session_start`), as Codex's do. */
export function traeHookEventLabel(eventName: string): string {
  return eventName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
}

export function buildTraeManagedHook(command: string, eventName: TraeHookEvent): HookCommandConfig {
  // Codex caps Interrupt at 3s; 3 is within any cap, so the hashed timeout is the written one.
  const timeout = eventName === 'Interrupt' ? 3 : MANAGED_HOOK_TIMEOUT_SECONDS
  return { type: 'command', command, timeout }
}

/**
 * TRAE's `trusted_hash`: sha256 of compact, key-sorted `{"event_name","hooks":[handler]}`.
 * Unlike Codex it does not clamp SessionEnd's timeout, so Codex's hash cannot stand in.
 */
export function computeTraeHookTrustedHash(
  eventLabel: string,
  hook: Pick<HookCommandConfig, 'command' | 'timeout' | 'async'>
): string {
  const identity = {
    event_name: eventLabel,
    hooks: [
      {
        async: hook.async ?? false,
        command: hook.command,
        timeout: Math.max(1, hook.timeout ?? 600),
        type: 'command'
      }
    ]
  }
  return `sha256:${createHash('sha256').update(JSON.stringify(identity)).digest('hex')}`
}
