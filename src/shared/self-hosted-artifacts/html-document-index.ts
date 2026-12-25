import { fingerprintPayload } from './html-fingerprint'
import type { HtmlAnchorEvidence, HtmlPoint } from './html-anchor'
import { domPoint, isHiddenElement, nodeAtPoint, PRIVATE_HTML } from './html-dom-point'
import {
  findHtmlQuoteOffset,
  hiddenHtmlCopies,
  hiddenHtmlText,
  sameHtmlBlocks,
  htmlBlockEvidence,
  htmlQuoteLength,
  htmlRunAt,
  isHtmlBlockTag,
  normalizeHtmlQuote,
  type HiddenHtmlText,
  type HtmlQuoteAnchor
} from './html-quote'

export type HtmlLocation = {
  state: 'exact' | 'changed' | 'deleted' | 'hidden' | 'ambiguous' | 'missing'
  range?: Range
  element?: Element
}
const SKIP = 'script,style,noscript,template,iframe,canvas,title'
type Run = { node: Text; start: number; end: number; offset: number; block: number }
type Block = { element: Element; start: number; end: number; heading?: number; digest?: string }

function excerpt(value: string): string {
  return value.replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '').trim()
}

// Runs retain the mapping through collapsed whitespace without a DOM point per character.
export function indexHtmlDocument(doc: Document) {
  const win = doc.defaultView ?? window
  const runs: Run[] = []
  const blocks: Block[] = []
  const privateNodes: Element[] = []
  const barriers: number[] = []
  const excluded = new Set<Element>()
  const hiddenText: HiddenHtmlText[] = []
  let text = ''
  let space = false
  let heading: number | undefined
  function readHidden(node: ChildNode) {
    if (node instanceof win.Text) {
      return node.data
    }
    if (node instanceof win.Element && !node.matches(SKIP) && !node.matches(PRIVATE_HTML)) {
      return { tag: node.localName, children: node.childNodes }
    }
    return undefined
  }
  function visit(parent: Element, owner: Element, depth: number): void {
    for (const node of parent.childNodes) {
      if (node instanceof win.Text) {
        const data = node.data
        let last = 0
        for (const match of data.matchAll(/\S+/g)) {
          if (text && (space || last < match.index)) {
            text += ' '
          }
          const start = text.length
          text += match[0]
          if (blocks.at(-1)?.element !== owner) {
            if (/^h[1-6]$/.test(owner.localName)) {
              heading = blocks.length
            }
            blocks.push({ element: owner, start, end: text.length, heading })
          }
          const block = blocks.length - 1
          blocks[block]!.end = text.length
          runs.push({ node, start, end: text.length, offset: match.index, block })
          last = match.index + match[0].length
          space = false
        }
        space ||= last < data.length
      } else if (node instanceof win.Element) {
        if (node.matches(PRIVATE_HTML) || depth >= 126) {
          privateNodes.push(node)
          barriers.push(text.length)
          space = true
          continue
        }
        if (node.matches(SKIP)) {
          continue
        }
        if (
          isHiddenElement(node) ||
          (parent.matches('details:not([open])') && node.localName !== 'summary')
        ) {
          hiddenText.push({
            point: domPoint(node, 0),
            text: () => hiddenHtmlText(node.childNodes, readHidden)
          })
          excluded.add(node)
          barriers.push(text.length)
          continue
        }
        const block = isHtmlBlockTag(node.localName)
        space ||= block
        visit(node, block ? node : owner, depth + 1)
        space ||= block
      }
    }
  }
  if (!doc.body.closest(PRIVATE_HTML) && !isHiddenElement(doc.body)) {
    visit(doc.body, doc.body, 0)
  }

  function digest(i: number | undefined): string | undefined {
    const b = i === undefined ? undefined : blocks[i]
    return b ? (b.digest ??= fingerprintPayload(text.slice(b.start, b.end))) : undefined
  }

  function points(start: number, end: number, checkHidden = true) {
    const first = htmlRunAt(runs, start)
    const last = htmlRunAt(runs, end - 1)
    if (!first || !last) {
      return null
    }
    const point = domPoint(first.node, first.offset + start - first.start)
    return {
      start: point,
      end: domPoint(last.node, last.offset + end - last.start),
      ...htmlBlockEvidence(blocks, first.block, last.block, start, end, digest),
      hiddenCopies: checkHidden
        ? hiddenHtmlCopies(hiddenText, point, text, blocks[first.block]!, start, end)
        : undefined
    }
  }

  function sensitive(range: Range): boolean {
    return privateNodes.some((el) => range.intersectsNode(el))
  }

  function blockIdentity(
    start: number,
    full: string,
    selected: NonNullable<ReturnType<typeof points>>
  ) {
    let duplicate = false
    let candidates = 0
    for (let at = text.indexOf(full); at !== -1; at = text.indexOf(full, at + 1)) {
      if (++candidates > 2048 || candidates * full.length > 8_000_000) {
        return 'ambiguous'
      }
      const other = at !== start && points(at, at + full.length, false)
      if (!other || !sameHtmlBlocks(selected, other)) {
        continue
      }
      if (other.before === selected.before && other.after === selected.after) {
        return 'ambiguous'
      }
      duplicate = true
    }
    return duplicate ? 'neighbors' : 'unique'
  }

  function capture(range: Range): HtmlQuoteAnchor | null {
    if (sensitive(range)) {
      return null
    }
    let start = -1
    let end = -1
    let low = 0
    let high = runs.length
    while (low < high) {
      const mid = (low + high) >>> 1
      const run = runs[mid]!
      if (range.comparePoint(run.node, run.offset + run.end - run.start) < 0) {
        low = mid + 1
      } else {
        high = mid
      }
    }
    for (let i = low; i < runs.length; i++) {
      const run = runs[i]!
      const { node, offset } = run
      if (range.comparePoint(node, offset) > 0) {
        break
      }
      const from = range.startContainer === node ? Math.max(0, range.startOffset - offset) : 0
      const to =
        range.endContainer === node
          ? Math.min(run.end - run.start, range.endOffset - offset)
          : run.end - run.start
      if (from >= to) {
        continue
      }
      if (start < 0) {
        start = run.start + from
      }
      end = run.start + to
    }
    const endpoints = start < 0 ? null : points(start, end)
    if (!endpoints) {
      return null
    }
    endpoints.start.tag = blocks[htmlRunAt(runs, start)!.block]!.element.localName
    endpoints.end.tag = blocks[htmlRunAt(runs, end - 1)!.block]!.element.localName
    const full = text.slice(start, end)
    const quote = excerpt(full.slice(0, 2000))
    if (!quote || full !== excerpt(full)) {
      return null
    }
    const repeated = text.indexOf(full) !== text.lastIndexOf(full)
    return {
      quote,
      anchorContext: {
        offset: start,
        prefix: excerpt(
          text.slice(Math.max(barriers.findLast((i) => i < start) ?? 0, start - 64), start)
        ),
        suffix: excerpt(
          text.slice(end, Math.min(barriers.find((i) => i >= end) ?? text.length, end + 64))
        ),
        html: {
          version: 2,
          ...endpoints,
          length: full.length,
          digest: fingerprintPayload(full),
          repeated,
          blockIdentity: repeated ? blockIdentity(start, full, endpoints) : 'unique'
        }
      }
    }
  }

  function hidden(point: HtmlPoint): boolean {
    if (point.ownKey && hiddenText.some((copy) => copy.point.key === point.key)) {
      return true
    }
    const node = nodeAtPoint(doc, point)
    if (!node || node.nodeType !== 3 || domPoint(node, 0).key !== point.key) {
      return false
    }
    for (let el = node.parentElement; el; el = el.parentElement) {
      if (excluded.has(el)) {
        return true
      }
    }
    return false
  }

  function nearby(html: HtmlAnchorEvidence): HtmlLocation | null {
    if (html.before && html.after) {
      const before = blocks.findIndex((_, i) => digest(i) === html.before)
      const after = blocks.findIndex((_, i) => digest(i) === html.after)
      if (
        before !== -1 &&
        after > before &&
        !blocks.some(
          (_, i) =>
            (i !== before && digest(i) === html.before) || (i !== after && digest(i) === html.after)
        )
      ) {
        if (after === before + 1 && !excluded.size && !privateNodes.length) {
          return { state: 'deleted', element: blocks[after]!.element }
        }
        if (after === before + 2 && html.block) {
          const block = blocks[before + 1]!
          const run = htmlRunAt(runs, block.start)
          if (run && domPoint(run.node, 0).key === html.start.key) {
            return { state: 'changed', element: block.element }
          }
        }
      }
    }
    if (html.start.ownKey && html.blockIdentity !== 'neighbors') {
      const matches = blocks.filter((b) => {
        const run = htmlRunAt(runs, b.start)
        return run && domPoint(run.node, 0).key === html.start.key
      })
      if (matches.length === 1) {
        return { state: 'changed', element: matches[0]!.element }
      }
    }
    return null
  }

  function resolve(mark: HtmlQuoteAnchor): HtmlLocation {
    const html = mark.anchorContext?.html
    if (html?.blockIdentity === 'ambiguous') {
      return { state: 'ambiguous' }
    }
    if (html && (hidden(html.start) || hidden(html.end))) {
      return { state: 'hidden' }
    }
    const start = findHtmlQuoteOffset(text, mark, points)
    if (start < 0) {
      const near = html && nearby(html)
      return (
        near ?? { state: text.includes(normalizeHtmlQuote(mark.quote)) ? 'ambiguous' : 'missing' }
      )
    }
    const end = start + htmlQuoteLength(mark)
    const first = htmlRunAt(runs, start)
    const last = htmlRunAt(runs, end - 1)
    if (!first || !last) {
      return { state: 'missing' }
    }
    const range = doc.createRange()
    range.setStart(first.node, first.offset + start - first.start)
    range.setEnd(last.node, last.offset + end - last.start)
    if (sensitive(range)) {
      return { state: 'missing' }
    }
    return [...range.getClientRects()].some((r) => r.width && r.height)
      ? { state: 'exact', range }
      : { state: 'hidden' }
  }
  return { capture, resolve, locate: (mark: HtmlQuoteAnchor) => resolve(mark).range ?? null }
}
