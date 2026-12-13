import { holdsEntryAtApprovedSlot } from '../../codex/trust/hooks/codex-hook-approval-first-write'
import {
  normalizeCodexHookTrustLookupKey,
  parseCodexTrustKey
} from '../../codex/trust/identity/codex-trust-identity'
import {
  readHookTrustBlockTexts,
  restoreHookTrustBlockContent
} from '../../codex/trust/toml/config-toml-hook-trust-edit'
import { editLoadableHookTrustConfig } from '../../codex/trust/toml/config-toml-trust'
import { editTraeTrust, type TraeHooksPlan, type TraeTrustBlock } from './trae-hooks-plan'

/** One published trust edit: the content it replaced, the content it wrote, the keys it touched. */
export type TraeTrustWrite = {
  before: string
  after: string
  keys: string[]
  approvals: TraeTrustBlock[]
}

/** Applies the plan's trust edit to traecli.toml; null when it changed nothing. */
export function writeTraeTrust(tomlPath: string, plan: TraeHooksPlan): TraeTrustWrite | null {
  let written: TraeTrustWrite | null = null
  editLoadableHookTrustConfig(tomlPath, plan.trust.length > 0 ? 'seed' : 'skip', (existing) => {
    const edit = editTraeTrust(existing, plan)
    written =
      edit.content === existing
        ? null
        : { before: existing, after: edit.content, keys: edit.keys, approvals: plan.trust }
    return edit.content
  })
  return written
}

const sameTexts = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((text, index) => text === right[index])

/** Approvals whose hook a concurrent publisher already placed at their slot; those must stay. */
function approvalsInUse(hooksJsonPath: string, approvals: readonly TraeTrustBlock[]): Set<string> {
  return new Set(
    approvals.flatMap(({ key, command }) => {
      const slot = parseCodexTrustKey(key)
      return slot && holdsEntryAtApprovedSlot(hooksJsonPath, { ...slot, command })
        ? [normalizeCodexHookTrustLookupKey(key)]
        : []
    })
  )
}

/** As codex-hook-approval-first-write.ts rolls back: only records still as Orca wrote them go back. */
export function takeBackTraeTrust(
  tomlPath: string,
  hooksJsonPath: string,
  written: TraeTrustWrite
): void {
  try {
    const inUse = approvalsInUse(hooksJsonPath, written.approvals)
    const keys = [
      ...new Map(written.keys.map((key) => [normalizeCodexHookTrustLookupKey(key), key])).entries()
    ].flatMap(([lookupKey, key]) => (inUse.has(lookupKey) ? [] : [key]))
    editLoadableHookTrustConfig(tomlPath, 'skip', (current) => {
      if (inUse.size === 0 && current === written.after) {
        return written.before
      }
      const restores = keys.flatMap((key) => {
        const blocks = readHookTrustBlockTexts(written.before, key)
        const ours = readHookTrustBlockTexts(written.after, key)
        return !sameTexts(blocks, ours) && sameTexts(readHookTrustBlockTexts(current, key), ours)
          ? [{ key, blocks }]
          : []
      })
      return restoreHookTrustBlockContent(current, restores)
    })
  } catch (error) {
    console.warn('[trae-hooks] could not take back hook trust:', error)
  }
}
