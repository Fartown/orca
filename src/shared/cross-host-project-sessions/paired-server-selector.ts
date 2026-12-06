import { createHash } from 'node:crypto'
import { publicKeyFromBase64 } from '../remote-runtime/e2ee/node/e2ee-crypto'
import type { PersistedRuntimeEnvironment } from '../remote-runtime/host-catalog/runtime-environments'
import { resolveEnvironmentFromStore } from '../remote-runtime/host-store/runtime-environment-selection'
import { normalizeTypedName } from '../text/typed-name-normalization'

const LOCAL_RESERVED_NAME = 'local'

export type NamedPairedEnvironment = Pick<PersistedRuntimeEnvironment, 'id' | 'name'>

/**
 * Checks whether an environment name is safe to pass as a CLI flag argument (`--on` / `--environment`)
 * without shell quoting hazards, CLI flag confusion, or reserved-name collision.
 */
function isCliSafeEnvironmentName(name: string): boolean {
  return (
    /^[a-zA-Z0-9._][a-zA-Z0-9._:@-]*$/.test(name) &&
    normalizeTypedName(name) !== LOCAL_RESERVED_NAME
  )
}

/**
 * Selects the safest CLI `--on` / `--environment` argument for a paired environment.
 * Returns `target.name` only when:
 * 1. `target.name` is safe for CLI parsing and not reserved (`local`, leading `-`, quotes, whitespace);
 * 2. No other environment shares the same normalized (case-insensitive) name;
 * 3. `resolveEnvironmentFromStore` round-trips `target.name` back to `target.id` (catching name == other.id).
 * Otherwise falls back to `target.id`.
 */
export function selectSafePairedServerArg(
  environments: readonly NamedPairedEnvironment[],
  target: NamedPairedEnvironment
): string {
  const { name, id } = target
  if (!isCliSafeEnvironmentName(name)) {
    return id
  }
  const normalizedTarget = normalizeTypedName(name)
  let normalizedMatches = 0
  for (const entry of environments) {
    if (normalizeTypedName(entry.name) === normalizedTarget) {
      normalizedMatches += 1
      if (normalizedMatches > 1) {
        return id
      }
    }
  }
  try {
    const resolved = resolveEnvironmentFromStore({ environments }, name)
    if (resolved.id !== id) {
      return id
    }
  } catch {
    return id
  }
  return name
}

/**
 * Derives a stable, non-secret `remote:key:<16-hex>` hostId from a paired connection's public key.
 * Different Base64 spellings (padded vs unpadded vs URL-safe) of the same 32-byte key yield the exact same hostId.
 */
export function formatUnsavedRemoteHostId(publicKeyB64: string): string {
  const bytes = publicKeyFromBase64(publicKeyB64.trim())
  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
  return `remote:key:${digest}`
}
