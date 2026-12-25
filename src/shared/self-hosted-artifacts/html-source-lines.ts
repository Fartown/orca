import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes } from 'parse5'
import { fingerprintPayload } from './html-fingerprint'
import type { HtmlPoint } from './html-anchor'
import {
  findHtmlQuoteOffset,
  hiddenHtmlCopies,
  hiddenHtmlText,
  htmlBlockEvidence,
  htmlPoint,
  htmlQuoteLength,
  htmlRunAt,
  isHtmlBlockTag,
  normalizeHtmlQuote,
  sameHtmlPath,
  type HiddenHtmlText,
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
type Block = { start: number; end: number; tag: string; heading?: number; digest?: string }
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
  let hasScript = false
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
        hasScript ||= tag === 'script'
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
  const hiddenText: HiddenHtmlText[] = []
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
          blocks.push({ start, end: text.length, tag: owner.tagName, heading })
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
  function readHidden(node: DefaultTreeAdapterTypes.ChildNode) {
    if ('value' in node) {
      return node.value
    }
    if ('tagName' in node && !SKIP.has(node.tagName) && !privateElement(node)) {
      return { tag: node.tagName, children: node.childNodes }
    }
    return undefined
  }
  function visit(el: Element, owner: Element, folded = false): void {
    if (path.length > 256) {
      throw new SourceLimit('too-large')
    }
    const block = isHtmlBlockTag(el.tagName)
    const closed = el.tagName === 'details' && !el.attrs.some(({ name }) => name === 'open')
    ancestors.push({
      tag: el.tagName,
      attr: (name) => el.attrs.find((attr) => attr.name === name)?.value
    })
    if (hidden(el) || folded) {
      hiddenText.push({
        point: htmlPoint([...path], ancestors, 0),
        text: () => hiddenHtmlText(el.childNodes, readHidden)
      })
      ancestors.pop()
      return
    }
    space ||= block
    for (const [i, child] of el.childNodes.entries()) {
      // Include comments, spaces and CSS-hidden siblings in DOM paths even when excluded from text.
      path.push(i)
      if ('value' in child) {
        append(child, block ? el : owner)
      } else if ('tagName' in child && privateElement(child)) {
        space = true
      } else if ('tagName' in child && !SKIP.has(child.tagName)) {
        visit(child, block ? el : owner, closed && child.tagName !== 'summary')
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
  return { text, runs, blocks, hiddenText, hasScript }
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
  const { text, runs, blocks, hiddenText, hasScript } = index
  function digest(index: number | undefined): string | undefined {
    const block = index === undefined ? undefined : blocks[index]
    return block
      ? (block.digest ??= fingerprintPayload(text.slice(block.start, block.end)))
      : undefined
  }
  const points = (start: number, end: number, checkHidden: boolean) => {
    const first = htmlRunAt(runs, start)
    const last = htmlRunAt(runs, end - 1)
    if (!first || !last || Date.now() >= deadline) {
      return null
    }
    return {
      start: { ...first.point, offset: first.raw + start - first.start },
      end: { ...last.point, offset: last.raw + end - last.start },
      ...htmlBlockEvidence(blocks, first.block, last.block, start, end, digest),
      hiddenCopies: checkHidden
        ? hiddenHtmlCopies(hiddenText, first.point, text, blocks[first.block]!, start, end)
        : undefined
    }
  }
  return (anchor) => {
    const saved = anchor.anchorContext?.html
    if (saved?.element) {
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
      const repeated = saved?.repeated || text.includes(quote, at + 1)
      return { reason: repeated ? 'ambiguous' : 'changed' }
    }
    const first = htmlRunAt(runs, offset)
    const last = htmlRunAt(runs, offset + htmlQuoteLength(anchor) - 1)
    if (hasScript && saved && first && last && !(saved.start.ownKey && saved.end.ownKey)) {
      const conflicts = (point: HtmlPoint, run: Run) =>
        (point.tag === 'body' || isHtmlBlockTag(point.tag)) && point.tag !== blocks[run.block]!.tag
      // A whitespace node can give unrelated static and generated text the same path.
      const supported =
        saved.before || saved.after
          ? (saved.before && saved.before === digest(first.block - 1)) ||
            (saved.after && saved.after === digest(last.block + 1))
          : sameHtmlPath(saved.start, first.point) && sameHtmlPath(saved.end, last.point)
      if (conflicts(saved.start, first) || conflicts(saved.end, last) || !supported) {
        return { reason: 'no-static-match' }
      }
    }
    const startLine = first?.line
    const endLine = last?.line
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
