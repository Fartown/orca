const RATE_WINDOW_MS = 60_000
const RATE_MAX_PER_ADDRESS = 20
const RATE_MAX_ADDRESSES = 1_024

export type ArtifactShareCommentRateLimiter = (address: string, now: number) => boolean

/** Bounds how fast one address can write; memory stays bounded however many addresses call. */
export function createArtifactShareCommentRateLimiter(): ArtifactShareCommentRateLimiter {
  const recent = new Map<string, number[]>()
  return (address, now) => {
    const kept = (recent.get(address) ?? []).filter((at) => now - at < RATE_WINDOW_MS)
    if (kept.length >= RATE_MAX_PER_ADDRESS) {
      recent.set(address, kept)
      return false
    }
    recent.delete(address)
    const oldest = recent.keys().next()
    if (recent.size >= RATE_MAX_ADDRESSES && !oldest.done) {
      recent.delete(oldest.value)
    }
    recent.set(address, [...kept, now])
    return true
  }
}
