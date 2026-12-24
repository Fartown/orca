import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes } from 'parse5'
import { fingerprintPayload } from './html-fingerprint'
import type { HtmlPoint } from './html-anchor'
import {
  findHtmlQuoteOffset,
  htmlPoint,
  htmlQuoteLength,
  isHtmlBlockTag,
  normalizeHtmlQuote,
  type HtmlQuoteAnchor
} from './html-quote'

type Lines = { startLine: number; endLine: number }
type Reason = 'changed' | 'ambiguous' | 'no-static-match' | 'unreadable' | 'too-large' | 'timeout'
type Verify = (anchor: HtmlQuoteAnchor) => Lines | { reason: Reason }
type Run = {
  start: number
  end: number
  raw: number
  line: number
  point: HtmlPoint
  block: number
}
type Block = { start: number; end: number; heading?: number; digest?: string }
type Element = DefaultTreeAdapterTypes.Element
type Ancestor = Parameters<typeof htmlPoint>[1][number]
const SKIP = new Set('head script style template noscript iframe canvas title'.split(' '))
const HIDDEN_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|content-visibility\s*:\s*hidden|opacity\s*:\s*0)\s*(?:!\s*important\s*)?(?:;|$)/i

function privateElement(node: Element): boolean {
  return (
    ['input', 'textarea', 'select', 'datalist'].includes(node.tagName) ||
    node.attrs.some(
      ({ name, value }) =>
        (name === 'contenteditable' && value.toLowerCase() !== 'false') ||
        (name === 'role' && (value === 'textbox' || value === 'searchbox'))
    )
  )
}

function hidden(node: Element): boolean {
  return (
    SKIP.has(node.tagName) ||
    (node.tagName === 'dialog' && !node.attrs.some(({ name }) => name === 'open')) ||
    node.attrs.some(
      ({ name, value }) => name === 'hidden' || (name === 'style' && HIDDEN_STYLE.test(value))
    )
  )
}

const MAX_RUNS = 250_000
const LINE_BREAK = /\r\n?|\n|&(?:NewLine;|#(?:0*10(?!\d)|[xX]0*[aA](?![\da-fA-F]));?)/g
class SourceLimit extends Error {
  constructor(readonly reason: Reason) {
    super(reason)
  }
}

function indexSource(html: string, deadline: number) {
  let nodes = 0
  let depth = 0
  function checkBudget(): void {
    if (++nodes > 100_000 || depth > 256) {
      throw new SourceLimit('too-large')
    }
    if (Date.now() >= deadline) {
      throw new SourceLimit('timeout')
    }
  }
  const doc = parse(html, {
    sourceCodeLocationInfo: true,
    treeAdapter: {
      ...defaultTreeAdapter,
      createElement(tag, namespace, attrs) {
        checkBudget()
        return defaultTreeAdapter.createElement(tag, namespace, attrs)
      },
      createCommentNode(data) {
        checkBudget()
        return defaultTreeAdapter.createCommentNode(data)
      },
      onItemPush() {
        depth++
      },
      onItemPop() {
        depth--
      }
    }
  })
  const runs: Run[] = []
  const blocks: Block[] = []
  let previous: Element | undefined
  let heading: number | undefined
  const path: number[] = []
  const ancestors: Ancestor[] = []
  let text = ''
  let space = false
  function append(node: DefaultTreeAdapterTypes.TextNode, owner: Element): void {
    if (Date.now() >= deadline) {
      throw new SourceLimit('timeout')
    }
    if (!/\S/.test(node.value)) {
      space ||= !!node.value
      return
    }
    const location = node.sourceCodeLocation
    if (!location) {
      throw new SourceLimit('unreadable')
    }
    const point = htmlPoint([...path], ancestors, 0)
    const lines = node.value.split('\n', MAX_RUNS + 1)
    if (lines.length > MAX_RUNS) {
      throw new SourceLimit('too-large')
    }
    // Entity line feeds do not advance the physical line or alter the decoded DOM offset.
    let line = location.startLine
    const pre =
      (owner.tagName === 'pre' || owner.tagName === 'listing') &&
      location.startOffset === owner.sourceCodeLocation?.startTag?.endOffset
    const breaks =
      !pre && location.endLine - line === lines.length - 1
        ? undefined
        : html.slice(location.startOffset, location.endOffset).matchAll(LINE_BREAK)
    let next = breaks?.next().value
    // parse5 can retain pre's discarded first line feed in the source span.
    if (pre && next?.index === 0) {
      line += Number(next[0][0] !== '&')
      next = breaks?.next().value
    }
    let raw = 0
    for (const row of lines) {
      let last = 0
      for (const match of row.matchAll(/\S+/g)) {
        if (runs.length >= MAX_RUNS) {
          throw new SourceLimit('too-large')
        }
        if (text && (space || last < match.index)) {
          text += ' '
        }
        space = false
        const start = text.length
        text += match[0]
        if (previous !== owner) {
          previous = owner
          if (/^h[1-6]$/.test(owner.tagName)) {
            heading = blocks.length
          }
          blocks.push({ start, end: text.length, heading })
        }
        const block = blocks.length - 1
        blocks[block]!.end = text.length
        runs.push({ start, end: text.length, raw: raw + match.index, line, point, block })
        last = match.index + match[0].length
      }
      raw += row.length + 1
      space ||= last < row.length || raw <= node.value.length
      if (raw <= node.value.length) {
        line += Number(next?.[0][0] !== '&')
        next = breaks?.next().value
      }
    }
    // Malformed tables can merge text across non-contiguous source spans.
    if (line !== location.endLine) {
      throw new SourceLimit('unreadable')
    }
  }
  function visit(el: Element, owner: Element): void {
    if (path.length > 256) {
      throw new SourceLimit('too-large')
    }
    const block = isHtmlBlockTag(el.tagName)
    const closed = el.tagName === 'details' && !el.attrs.some(({ name }) => name === 'open')
    space ||= block
    ancestors.push({
      tag: el.tagName,
      attr: (name) => el.attrs.find((attr) => attr.name === name)?.value
    })
    for (const [i, child] of el.childNodes.entries()) {
      // Include comments, spaces and CSS-hidden siblings in DOM paths even when excluded from text.
      path.push(i)
      if ('value' in child) {
        append(child, block ? el : owner)
      } else if ('tagName' in child && privateElement(child)) {
        space = true
      } else if ('tagName' in child && !hidden(child) && (!closed || child.tagName === 'summary')) {
        visit(child, block ? el : owner)
      }
      path.pop()
    }
    ancestors.pop()
    space ||= block
  }
  const root = doc.childNodes.find((child) => child.nodeName === 'html')
  const body =
    root && 'childNodes' in root && root.childNodes.find((child) => child.nodeName === 'body')
  if (body && 'tagName' in body && !hidden(body) && !privateElement(body)) {
    visit(body, body)
  }
  return { text, runs, blocks }
}

function runAt(runs: Run[], offset: number): Run | undefined {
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

export function createHtmlSourceVerifier(html: string, deadline = Infinity): Verify {
  if (html.length > 8 * 1024 * 1024) {
    return () => ({ reason: 'too-large' })
  }
  let index: ReturnType<typeof indexSource>
  try {
    index = indexSource(html, deadline)
  } catch (error) {
    return () => ({ reason: error instanceof SourceLimit ? error.reason : 'unreadable' })
  }
  const { text, runs, blocks } = index
  function digest(index: number | undefined): string | undefined {
    const block = index === undefined ? undefined : blocks[index]
    return block
      ? (block.digest ??= fingerprintPayload(text.slice(block.start, block.end)))
      : undefined
  }
  const points = (start: number, end: number) => {
    const first = runAt(runs, start)
    const last = runAt(runs, end - 1)
    if (!first || !last || Date.now() >= deadline) {
      return null
    }
    return {
      start: { ...first.point, offset: first.raw + start - first.start },
      end: { ...last.point, offset: last.raw + end - last.start },
      heading: digest(blocks[first.block]?.heading),
      block: first.block === last.block ? digest(first.block) : undefined,
      before: digest(first.block - 1),
      after: digest(last.block + 1)
    }
  }
  return (anchor) => {
    if (anchor.anchorContext?.html?.element) {
      return { reason: 'no-static-match' }
    }
    const offset = findHtmlQuoteOffset(text, anchor, points, 'source')
    if (Date.now() >= deadline) {
      return { reason: 'timeout' }
    }
    if (offset < 0) {
      const quote = normalizeHtmlQuote(anchor.quote)
      const at = text.indexOf(quote)
      if (!quote || at === -1) {
        return { reason: 'no-static-match' }
      }
      return {
        reason:
          anchor.anchorContext?.html?.repeated || text.includes(quote, at + 1)
            ? 'ambiguous'
            : 'changed'
      }
    }
    const startLine = runAt(runs, offset)?.line
    const endLine = runAt(runs, offset + htmlQuoteLength(anchor) - 1)?.line
    return startLine && endLine && startLine <= endLine
      ? { startLine, endLine }
      : { reason: 'unreadable' }
  }
}

export function createHtmlSourceLocator(html: string): (anchor: HtmlQuoteAnchor) => Lines | null {
  const verify = createHtmlSourceVerifier(html)
  return (anchor) => {
    const result = verify(anchor)
    return 'reason' in result ? null : result
  }
}
