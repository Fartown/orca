import {
  createManagedCommandMatcher,
  type ManagedCommandPredicate
} from '../../agent-hooks/installation/commands/managed-hook-command-matching'
import type { HookCommandConfig } from '../../agent-hooks/installation/configuration/hook-config-schema'
import { isPlainObject } from '../../agent-hooks/installation/configuration/hooks-json-read'
import { escapeTomlBasicString } from '../../codex/configuration/toml/config-toml-syntax'
import { normalizeCodexTrustSourcePath } from '../../codex/trust/identity/codex-trust-identity'
import {
  getTrustKeyWriteVariants,
  moveHookTrustContent,
  removeHookTrustContent
} from '../../codex/trust/toml/config-toml-hook-trust-edit'
import {
  buildTraeManagedHook,
  computeTraeHookTrustedHash,
  TRAE_HOOK_EVENTS,
  traeHookEventLabel,
  type TraeHookEvent
} from './trae-hook-definition'

export type TraeTrustBlock = { eventName: string; key: string; hash: string }

/** One edit of hooks.json plus the matching edit of traecli.toml's position-keyed trust records. */
export type TraeHooksPlan = {
  hooks: Record<string, unknown>
  hooksChanged: boolean
  /** Records at positions Orca's entries leave or newly take. */
  removeKeys: string[]
  /** Records that follow other tools' entries when Orca's removal shifts them. */
  moves: { oldKey: string; newKey: string }[]
  trust: TraeTrustBlock[]
  /** Events Orca could not join because their value is not a list. */
  skippedEvents: string[]
}

type Position = { group: number; handler: number }

function trustKey(sourcePath: string, eventName: string, position: Position): string {
  return `${normalizeCodexTrustSourcePath(sourcePath)}:${traeHookEventLabel(eventName)}:${position.group}:${position.handler}`
}

function isTraeHookEvent(eventName: string): eventName is TraeHookEvent {
  return TRAE_HOOK_EVENTS.some((event) => event === eventName)
}

function isManagedHook(hook: unknown, isManaged: ManagedCommandPredicate): boolean {
  return isPlainObject(hook) && typeof hook.command === 'string' && isManaged(hook.command)
}

/** Keeps the first Orca handler in place (so nothing shifts on reinstall) and drops the rest. */
function editEventDefinitions(
  definitions: readonly unknown[],
  desired: HookCommandConfig | null,
  isManaged: ManagedCommandPredicate
): {
  definitions: unknown[]
  orcaBefore: Position[]
  orcaAfter: Position | null
  shifted: { from: Position; to: Position }[]
} {
  const next: unknown[] = []
  const orcaBefore: Position[] = []
  const shifted: { from: Position; to: Position }[] = []
  let orcaAfter: Position | null = null
  definitions.forEach((definition, group) => {
    if (!isPlainObject(definition) || !Array.isArray(definition.hooks)) {
      next.push(definition)
      return
    }
    const hooks: unknown[] = []
    definition.hooks.forEach((hook: unknown, handler) => {
      if (!isManagedHook(hook, isManaged)) {
        const to = { group: next.length, handler: hooks.length }
        if (to.group !== group || to.handler !== handler) {
          shifted.push({ from: { group, handler }, to })
        }
        hooks.push(hook)
        return
      }
      orcaBefore.push({ group, handler })
      if (desired && !orcaAfter) {
        orcaAfter = { group: next.length, handler: hooks.length }
        hooks.push(desired)
      }
    })
    if (hooks.length > 0) {
      next.push({ ...definition, hooks })
    }
  })
  if (desired && !orcaAfter) {
    orcaAfter = { group: next.length, handler: 0 }
    next.push({ hooks: [desired] })
  }
  return { definitions: next, orcaBefore, orcaAfter, shifted }
}

/**
 * Adds (command) or strips (null) Orca's entries; other tools' entries keep their bytes and order.
 * `sourcePath` is the hooks.json path TRAE keys trust by (its home resolved through symlinks).
 */
export function planTraeHooks(
  currentHooks: unknown,
  options: { sourcePath: string; command: string | null; scriptFileName: string }
): TraeHooksPlan {
  const isManaged = createManagedCommandMatcher(options.scriptFileName)
  const current = isPlainObject(currentHooks) ? currentHooks : {}
  const hooks: Record<string, unknown> = { ...current }
  const plan: TraeHooksPlan = {
    hooks,
    hooksChanged: false,
    removeKeys: [],
    moves: [],
    trust: [],
    skippedEvents: []
  }
  const eventNames = [
    ...Object.keys(current),
    ...(options.command ? TRAE_HOOK_EVENTS.filter((name) => !Object.hasOwn(current, name)) : [])
  ]
  for (const eventName of eventNames) {
    const value = current[eventName]
    const desired =
      options.command && isTraeHookEvent(eventName)
        ? buildTraeManagedHook(options.command, eventName)
        : null
    if (value !== undefined && !Array.isArray(value)) {
      if (desired) {
        plan.skippedEvents.push(eventName)
      }
      continue
    }
    const edit = editEventDefinitions(value ?? [], desired, isManaged)
    const key = (position: Position): string => trustKey(options.sourcePath, eventName, position)
    for (const position of edit.orcaBefore) {
      plan.removeKeys.push(key(position))
    }
    for (const { from, to } of edit.shifted) {
      plan.moves.push({ oldKey: key(from), newKey: key(to) })
    }
    if (desired && edit.orcaAfter) {
      plan.removeKeys.push(key(edit.orcaAfter))
      plan.trust.push({
        eventName,
        key: key(edit.orcaAfter),
        hash: computeTraeHookTrustedHash(traeHookEventLabel(eventName), desired)
      })
    }
    // An event list that held only Orca's entries disappears with them.
    if (edit.definitions.length === 0 && value !== undefined && value.length > 0) {
      delete hooks[eventName]
    } else if (edit.definitions.length > 0 || value !== undefined) {
      hooks[eventName] = edit.definitions
    }
  }
  plan.hooksChanged = JSON.stringify(hooks) !== JSON.stringify(current)
  return plan
}

function formatTrustBlock({ key, hash }: TraeTrustBlock): string {
  return getTrustKeyWriteVariants(key)
    .map(
      (variant) =>
        `[hooks.state."${escapeTomlBasicString(variant)}"]\nenabled = true\ntrusted_hash = "${escapeTomlBasicString(hash)}"\n`
    )
    .join('\n')
}

/**
 * Drops Orca's records, carries shifted records along, then appends Orca's records with no blank
 * line before them, so removing them later restores the file's bytes exactly.
 */
export function applyTraeTrustPlan(
  content: string,
  plan: Pick<TraeHooksPlan, 'removeKeys' | 'moves' | 'trust'>
): string {
  const removed = removeHookTrustContent(content, plan.removeKeys)
  const moved = plan.moves.length > 0 ? moveHookTrustContent(removed, plan.moves) : removed
  if (plan.trust.length === 0) {
    return moved
  }
  const blocks = plan.trust.map(formatTrustBlock).join('\n')
  if (moved.length === 0 || moved.endsWith('\n')) {
    return `${moved}${blocks}`
  }
  return `${moved}\n${blocks}`
}
