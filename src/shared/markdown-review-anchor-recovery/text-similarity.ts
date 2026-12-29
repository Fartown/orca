const MAX_LCS_QUOTE_LENGTH = 160

/**
 * Lowercases text while guaranteeing 1:1 UTF-16 index alignment (skips code units like U+0130
 * whose `.toLowerCase()` expands to multiple code units).
 */
export function toLengthPreservingLowerCase(value: string): string {
  const lower = value.toLowerCase()
  if (lower.length === value.length) {
    return lower
  }
  let out = ''
  for (let index = 0; index < value.length; index += 1) {
    const ch = value.charAt(index)
    const mapped = ch.toLowerCase()
    out += mapped.length === 1 ? mapped : ch
  }
  return out
}

export function buildBigramCounts(value: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (let index = 0; index < value.length - 1; index += 1) {
    const gram = value.slice(index, index + 2)
    counts.set(gram, (counts.get(gram) ?? 0) + 1)
  }
  return counts
}

export function bigramDiceWithNeedleCounts(
  needleBigrams: ReadonlyMap<string, number>,
  needleTotal: number,
  right: string
): number {
  if (needleTotal === 0 || right.length < 2) {
    return 0
  }
  const remaining = new Map(needleBigrams)
  let shared = 0
  for (let index = 0; index < right.length - 1; index += 1) {
    const gram = right.slice(index, index + 2)
    const count = remaining.get(gram) ?? 0
    if (count > 0) {
      remaining.set(gram, count - 1)
      shared += 1
    }
  }
  return (2 * shared) / (needleTotal + (right.length - 1))
}

export function bigramDice(left: string, right: string): number {
  if (left === right) {
    return left.length > 0 ? 1 : 0
  }
  if (left.length < 2 || right.length < 2) {
    return 0
  }
  return bigramDiceWithNeedleCounts(buildBigramCounts(left), left.length - 1, right)
}

export function bigramContainment(
  needleBigrams: ReadonlyMap<string, number>,
  needleTotal: number,
  haystack: string
): number {
  if (needleTotal === 0 || haystack.length < 2) {
    return 0
  }
  const remaining = new Map(needleBigrams)
  let matched = 0
  for (let index = 0; index < haystack.length - 1; index += 1) {
    const gram = haystack.slice(index, index + 2)
    const count = remaining.get(gram) ?? 0
    if (count > 0) {
      remaining.set(gram, count - 1)
      matched += 1
    }
  }
  return matched / needleTotal
}

function lcsSimilarity(left: string, right: string): number {
  if (!left || !right) {
    return 0
  }
  if (left === right) {
    return 1
  }
  const n = left.length
  const m = right.length
  let prev = new Uint16Array(m + 1)
  let curr = new Uint16Array(m + 1)
  for (let i = 1; i <= n; i += 1) {
    const ch = left.charCodeAt(i - 1)
    for (let j = 1; j <= m; j += 1) {
      curr[j] =
        ch === right.charCodeAt(j - 1)
          ? prev[j - 1]! + 1
          : prev[j]! >= curr[j - 1]!
            ? prev[j]!
            : curr[j - 1]!
    }
    const tmp = prev
    prev = curr
    curr = tmp
    curr.fill(0)
  }
  return (2 * prev[m]!) / (n + m)
}

export function measureTextSimilarity(
  needleLower: string,
  candidateLower: string,
  needleBigrams?: ReadonlyMap<string, number>
): number {
  const dice = needleBigrams
    ? bigramDiceWithNeedleCounts(needleBigrams, Math.max(0, needleLower.length - 1), candidateLower)
    : bigramDice(needleLower, candidateLower)
  if (
    needleLower.length > MAX_LCS_QUOTE_LENGTH ||
    candidateLower.length > MAX_LCS_QUOTE_LENGTH * 2
  ) {
    return dice
  }
  return 0.5 * dice + 0.5 * lcsSimilarity(needleLower, candidateLower)
}

function scoreEdgeContext(expected: string, actual: string, fromRight: boolean): number {
  if (!expected || !actual) {
    return 0
  }
  const left = toLengthPreservingLowerCase(expected)
  const right = toLengthPreservingLowerCase(actual)
  const maxCommon = Math.min(left.length, right.length)
  let edgeMatch = 0
  for (let i = 0; i < maxCommon; i += 1) {
    const lc = fromRight ? left.charCodeAt(left.length - 1 - i) : left.charCodeAt(i)
    const rc = fromRight ? right.charCodeAt(right.length - 1 - i) : right.charCodeAt(i)
    if (lc === rc) {
      edgeMatch += 1
    } else {
      break
    }
  }
  const edgeRatio = edgeMatch / left.length
  if (edgeRatio >= 0.99) {
    return 1
  }
  return Math.max(edgeRatio, 0.65 * edgeRatio + 0.35 * bigramDice(left, right))
}

export function scoreContextAt(
  fullText: string,
  start: number,
  end: number,
  prefix: string,
  suffix: string
): number {
  let weighted = 0
  let totalWeight = 0
  if (prefix) {
    const windowStart = Math.max(0, start - prefix.length - 4)
    const clipped = fullText.slice(windowStart, start).trimEnd().slice(-prefix.length)
    weighted += scoreEdgeContext(prefix, clipped, true) * prefix.length
    totalWeight += prefix.length
  }
  if (suffix) {
    const windowEnd = Math.min(fullText.length, end + suffix.length + 4)
    const clipped = fullText.slice(end, windowEnd).trimStart().slice(0, suffix.length)
    weighted += scoreEdgeContext(suffix, clipped, false) * suffix.length
    totalWeight += suffix.length
  }
  return totalWeight > 0 ? weighted / totalWeight : 0
}
