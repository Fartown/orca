import { sha256 } from '../hashing/sha256'

// Schema parsing and mobile projections can change property order without changing a note.
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return item
    }
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  })
}

// HTTP LAN pages may lack SubtleCrypto. The same synchronous digest is used in parse5 and Chromium.
export function fingerprintPayload(value: unknown): string {
  const digest = sha256(new TextEncoder().encode(canonicalJson(value)))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
