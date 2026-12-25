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
  'start' | 'end' | 'hiddenCopies' | keyof ReturnType<typeof htmlBlockEvidence>
>

export function htmlRunAt<T extends { start: number; end: number }>(
  runs: T[],
  offset: number
): T | undefined {
  let low = 0
  let high = runs.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (runs[mid]!.end <= offset) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  const run = runs[low]
  return run && run.start <= offset ? run : undefined
}

export type HiddenHtmlText = { point: HtmlPoint; text: () => string }

export function hiddenHtmlText<T>(
  nodes: Iterable<T>,
  read: (node: T) => string | { tag: string; children: Iterable<T> } | undefined,
  depth = 0
): string {
  let text = ''
  for (const node of nodes) {
    const value = read(node)
    if (typeof value === 'string') {
      text += value
    } else if (value && depth < 126) {
      const content = hiddenHtmlText(value.children, read, depth + 1)
      if (isHtmlBlockTag(value.tag)) {
        // Empty blocks such as <br> add space without changing the surrounding text owner.
        text += content.trim() ? `\0${content}\0` : ' '
      } else {
        text += content
      }
    }
  }
  return text
}

// Only the paths of matching hidden roots may leave the document.
export function hiddenHtmlCopies(
  hidden: HiddenHtmlText[],
  point: HtmlPoint,
  text: string,
  block: { start: number; end: number },
  start: number,
  end: number
): string | undefined {
  const paths: number[][] = []
  for (const copy of hidden) {
    if (copy.point.ownKey && copy.point.key !== point.key) {
      continue
    }
    const parts = copy.text().split('\0').map(normalizeHtmlQuote)
    const match = isHtmlBlockTag(copy.point.tag)
      ? parts.includes(text.slice(block.start, block.end))
      : parts.some((part) => part.includes(text.slice(start, Math.min(end, block.end))))
    if (match) {
      paths.push(copy.point.path)
    }
  }
  return paths.length ? fingerprintPayload(paths) : undefined
}

export function htmlBlockEvidence(
  blocks: { start: number; end: number; heading?: number }[],
  first: number,
  last: number,
  start: number,
  end: number,
  digest: (index: number | undefined) => string | undefined
) {
  const block = blocks[first]!
  return {
    heading: digest(block.heading),
    before: digest(first - 1),
    after: digest(last + 1),
    blockOffset: start - block.start,
    blockEndOffset: end - blocks[last]!.start,
    block: first === last ? digest(first) : undefined,
    // Keep paragraph boundaries even when the normalized selection joins them with a space.
    span:
      first === last
        ? undefined
        : fingerprintPayload(Array.from({ length: last - first + 1 }, (_, i) => digest(first + i)))
  }
}

export function sameHtmlBlocks(a: Endpoints, b: Endpoints): boolean {
  return (
    a.block === b.block &&
    a.span === b.span &&
    a.blockOffset === b.blockOffset &&
    a.blockEndOffset === b.blockEndOffset &&
    a.start.key === b.start.key &&
    a.end.key === b.end.key &&
    (!a.heading || a.heading === b.heading)
  )
}

function fieldLabel(prefix: string): string {
  return /[\p{L}_][\p{L}\p{N}_-]*[\s:\uff1a=]*$/u.exec(prefix)?.[0].trim() ?? ''
}

// An old offset or a surviving lone copy is never sufficient proof of identity.
export function findHtmlQuoteOffset(
  text: string,
  anchor: HtmlQuoteAnchor,
  points?: (start: number, end: number, checkHidden: boolean) => Endpoints | null,
  mode: 'source' | 'page' = 'page'
): number {
  const quote = normalizeHtmlQuote(anchor.quote)
  const { prefix = '', suffix = '', html } = anchor.anchorContext ?? {}
  const length = htmlQuoteLength(anchor)
  if (
    !quote ||
    html?.element ||
    html?.blockIdentity === 'ambiguous' ||
    length < quote.length ||
    length > text.length
  ) {
    return -1
  }
  if (html && length === quote.length && fingerprintPayload(quote) !== html.digest) {
    return -1
  }
  const complete = html?.blockEndOffset !== undefined
  const before = normalizeHtmlQuote(prefix)
  const after = normalizeHtmlQuote(suffix)
  const field = /^[\d$\u00a5\uffe5\u20ac+\-.]/u.test(quote) ? fieldLabel(before) : ''
  let best = -1
  let bestScore = -1
  let candidates = 0
  let matches = 0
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
      const current = points?.(at, end, !!html.hiddenCopies)
      if (!current) {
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
      if (quote.length !== length && fingerprintPayload(text.slice(at, end)) !== html.digest) {
        continue
      }
      const sameBoundary = html.before === current.before && html.after === current.after
      if (complete) {
        if (
          !html.blockIdentity ||
          !sameHtmlBlocks(html, current) ||
          (html.blockIdentity === 'neighbors' && !sameBoundary) ||
          (html.hiddenCopies && (!samePath || html.hiddenCopies !== current.hiddenCopies))
        ) {
          continue
        }
        // A new identical copy can inherit the old path and both excerpts.
        if (++matches > 1) {
          return -1
        }
        if (
          !strong &&
          !html.heading &&
          html.block === html.digest &&
          context === 2 &&
          current.before &&
          current.after &&
          html.before &&
          html.after &&
          html.before !== current.before &&
          html.after !== current.after
        ) {
          continue
        }
        best = at
        continue
      }
      // Old multi-node quotes without a block or ordered span cannot distinguish a replacement.
      if (
        html.span ||
        (!html.block && !strong && !sameHtmlPath(html.start, html.end)) ||
        (html.block && !sameBlock) ||
        html.start.key !== current.start.key ||
        html.end.key !== current.end.key ||
        html.start.tag !== current.start.tag ||
        html.end.tag !== current.end.tag ||
        (html.heading && html.heading !== current.heading)
      ) {
        continue
      }
      if (html.repeated) {
        const sameOccurrence =
          html.blockOffset === undefined ? sameOffset : html.blockOffset === current.blockOffset
        if (!sameOccurrence || !sameBlock || (!sameBoundary && html.blockIdentity !== 'unique')) {
          continue
        }
      }
      if (!strong && !context && !sameNeighbors && !sameBlock && !(samePath && sameOffset)) {
        continue
      }
      if (mode === 'source' && !strong && !samePath && !sameNeighbors) {
        continue
      }
      score += Number(sameNeighbors) * 4 + Number(sameBlock) * 2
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
