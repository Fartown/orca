import { fingerprintPayload } from './html-fingerprint'
import type { HtmlAnchorEvidence, HtmlPoint } from './html-anchor'

export type HtmlQuoteAnchor = {
  quote: string
  anchorContext?: { prefix?: string; suffix?: string; offset?: number; html?: HtmlAnchorEvidence }
}

const BLOCK_TAGS = new Set(
  `address article aside blockquote br caption center dd details dialog dir div dl dt fieldset
   figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre
   section summary table tbody td tfoot th thead tr ul`.split(/\s+/)
)

export function isHtmlBlockTag(tag: string): boolean {
  return BLOCK_TAGS.has(tag)
}

export function normalizeHtmlQuote(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function htmlQuoteLength(anchor: HtmlQuoteAnchor): number {
  return anchor.anchorContext?.html?.length ?? normalizeHtmlQuote(anchor.quote).length
}

export function htmlPoint(
  path: number[],
  ancestors: { tag: string; attr: (name: string) => string | null | undefined }[],
  offset: number
): HtmlPoint {
  const keys: string[][] = []
  let ownKey = false
  for (const { tag, attr } of ancestors) {
    if (isHtmlBlockTag(tag)) {
      ownKey = false
    }
    for (const name of [
      'id',
      'data-orca-anchor',
      'data-column-key',
      'data-id',
      'data-key',
      'data-field',
      'data-row-key',
      'data-testid',
      'href'
    ]) {
      const value = attr(name)
      if (value) {
        ownKey = tag !== 'body'
        keys.push([tag, name, value])
      }
    }
  }
  return {
    path,
    tag: ancestors.at(-1)?.tag ?? 'body',
    offset,
    ...(keys.length && { key: fingerprintPayload(keys), ownKey })
  }
}

export function sameHtmlPath(a: HtmlPoint, b: HtmlPoint): boolean {
  return a.path.length === b.path.length && a.path.every((n, i) => b.path[i] === n)
}

type Endpoints = Pick<
  HtmlAnchorEvidence,
  'start' | 'end' | 'heading' | 'block' | 'before' | 'after'
>

function fieldLabel(prefix: string): string {
  return /[\p{L}_][\p{L}\p{N}_-]*[\s:\uff1a=]*$/u.exec(prefix)?.[0].trim() ?? ''
}

// An old offset or a surviving lone copy is never sufficient proof of identity.
export function findHtmlQuoteOffset(
  text: string,
  anchor: HtmlQuoteAnchor,
  points?: (start: number, end: number) => Endpoints | null,
  mode: 'source' | 'page' = 'page'
): number {
  const quote = normalizeHtmlQuote(anchor.quote)
  const { prefix = '', suffix = '', html } = anchor.anchorContext ?? {}
  const length = htmlQuoteLength(anchor)
  if (!quote || html?.element || length < quote.length || length > text.length) {
    return -1
  }
  if (html && length === quote.length && fingerprintPayload(quote) !== html.digest) {
    return -1
  }
  const before = normalizeHtmlQuote(prefix)
  const after = normalizeHtmlQuote(suffix)
  const field = /^[\d$\u00a5\uffe5\u20ac+\-.]/u.test(quote) ? fieldLabel(before) : ''
  let best = -1
  let bestScore = -1
  let candidates = 0
  for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
    const end = at + length
    if (end > text.length) {
      break
    }
    if (++candidates > 2048 || candidates * length > 8_000_000) {
      return -1
    }
    const left = text.slice(Math.max(0, at - 65), at).trimEnd()
    const right = text.slice(end, end + 65).trimStart()
    const leftMatch = !!before && left.endsWith(before)
    const rightMatch = !!after && right.startsWith(after)
    const context = Number(leftMatch) + Number(rightMatch)
    let score = context
    if (field && !left.endsWith(field)) {
      continue
    }
    if (html) {
      const current = points?.(at, end)
      if (
        !current ||
        html.start.key !== current.start.key ||
        html.end.key !== current.end.key ||
        html.start.tag !== current.start.tag ||
        html.end.tag !== current.end.tag ||
        (html.heading && html.heading !== current.heading)
      ) {
        continue
      }
      const samePath =
        sameHtmlPath(html.start, current.start) && sameHtmlPath(html.end, current.end)
      const sameOffset =
        html.start.offset === current.start.offset && html.end.offset === current.end.offset
      const sameBlock = !!html.block && html.block === current.block
      const sameNeighbors =
        !!html.before &&
        !!html.after &&
        html.before === current.before &&
        html.after === current.after
      const strong = !!html.start.ownKey && !!html.end.ownKey
      if (
        html.repeated &&
        !strong &&
        !sameNeighbors &&
        !((html.heading || context) && (!before || leftMatch) && (!after || rightMatch))
      ) {
        continue
      }
      if (!strong && !context && !sameNeighbors && !sameBlock && !(samePath && sameOffset)) {
        continue
      }
      if (mode === 'source' && !strong && !samePath && !sameNeighbors) {
        continue
      }
      if (quote.length !== length && fingerprintPayload(text.slice(at, end)) !== html.digest) {
        continue
      }
      score += Number(sameNeighbors) * 4 + Number(sameBlock) * 2
      // Source text can also include CSS-hidden twins; only the exact raw endpoints disambiguate those.
      if (mode === 'source' && !html.repeated && samePath && sameOffset) {
        score += 8
      }
    } else if ((before || after) && !context) {
      continue
    }
    if (score > bestScore) {
      best = at
      bestScore = score
    } else if (score === bestScore) {
      best = -1
    }
  }
  return best
}
