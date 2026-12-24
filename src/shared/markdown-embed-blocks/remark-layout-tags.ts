import type { Data, Html, Nodes, PhrasingContent, RootContent } from 'mdast'
import type { Construct, Extension as SyntaxExtension, State } from 'micromark-util-types'
import type { Point, Position } from 'unist'
import { layoutProperties, type LayoutProperties } from './layout-look'
import {
  isUnfinishedLayoutTag,
  layoutTagLineEnd,
  mentionsLayoutTag,
  pairLayoutTags,
  readLayoutTags,
  type LayoutPart,
  type LayoutTag
} from './layout-tag'
import { isBlankRun, paragraphOf } from './paragraph-run'

/** A callout, a grid or a column with the blocks between its tags. */
export type LayoutBlock = {
  type: 'layoutBlock'
  children: RootContent[]
  data: Data & { hName: 'div'; hProperties: LayoutProperties }
  position?: Position
}

declare module 'mdast' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface.
  interface RootContentMap {
    layoutBlock: LayoutBlock
  }
}

const LESS_THAN = 60
const isLineEnd = (code: number | null): boolean => code === null || code < -2

/** Makes every line of layout tags a block of its own, so the lines around it are still Markdown. */
export function layoutTagSyntax(source: string): SyntaxExtension {
  const line: Construct = {
    name: 'layoutTagLine',
    tokenize(effects, ok, nok) {
      const isTagLine = layoutTagLineEnd(source, this.now().offset) !== null
      const inside: State = (code) => {
        if (isLineEnd(code)) {
          effects.exit('htmlFlowData')
          effects.exit('htmlFlow')
          return ok(code)
        }
        effects.consume(code)
        return inside
      }
      return (code) => {
        if (!isTagLine) {
          return nok(code)
        }
        effects.enter('htmlFlow')
        effects.enter('htmlFlowData')
        return inside(code)
      }
    }
  }
  return { flow: { [LESS_THAN]: line } }
}

type Part = LayoutPart & {
  /** The block the part was read from, which stays as it is when none of its tags count. */
  from: RootContent
  /** What the part is when it was only a piece of that block. */
  nodes: PhrasingContent[]
}

function tagOnLine(line: Html, { start, end }: LayoutTag): Html {
  const from = line.position?.start
  const point = ({ line, column, offset }: Point, by: number): Point => ({
    line,
    column: column + by,
    offset: offset === undefined ? undefined : offset + by
  })
  return {
    type: 'html',
    value: line.value.slice(start, end),
    position: from && { start: point(from, start), end: point(from, end) }
  }
}

const tagOf = (node: PhrasingContent): LayoutTag | undefined =>
  node.type === 'html' ? readLayoutTags(node.value)[0] : undefined

/** `takesRest` lets a tag that starts a line wait for its end; one inside a sentence is only a name. */
function partsOf(block: RootContent, takesRest: boolean): Part[] {
  if (block.type === 'html' && layoutTagLineEnd(block.value, 0) !== null) {
    return readLayoutTags(block.value).map((tag) => ({
      tag,
      isOpenEnded: takesRest,
      from: block,
      nodes: [tagOnLine(block, tag)]
    }))
  }
  if (block.type !== 'paragraph' || !block.children.some(tagOf)) {
    return [{ tag: null, from: block, nodes: [] }]
  }
  const parts: Part[] = []
  let isOpenEnded = takesRest && (tagOf(block.children[0])?.attributes.size ?? 0) > 0
  for (const node of block.children) {
    const tag = tagOf(node)
    const last = parts.at(-1)
    if (tag) {
      parts.push({ tag, isOpenEnded, from: block, nodes: [node] })
    } else {
      isOpenEnded &&= isBlankRun([node])
      if (last && !last.tag) {
        last.nodes.push(node)
      } else {
        parts.push({ tag: null, from: block, nodes: [node] })
      }
    }
  }
  return parts
}

/** A reply that ends halfway through a tag has nothing there yet, as far as its other tags go. */
function isTagArriving({ from, nodes }: Part): boolean {
  const [text, ...more] = from.type === 'paragraph' && nodes.length === 0 ? from.children : nodes
  return text?.type === 'text' && more.length === 0 && isUnfinishedLayoutTag(text.value)
}

function layOut(children: readonly RootContent[], takesRest: boolean): RootContent[] {
  const parts = children.flatMap((child) => partsOf(child, takesRest))
  const last = parts.at(-1)
  const arriving = takesRest && last && !last.tag && isTagArriving(last) ? last : null
  const counted = parts.filter(
    (part) =>
      part.tag || (part !== arriving && (part.nodes.length === 0 || !isBlankRun(part.nodes)))
  )
  const ends = new Map<Part, Part | undefined>()
  const taken = new Set<RootContent>()
  for (const [open, close] of pairLayoutTags(counted)) {
    ends.set(counted[open], counted[close])
    taken.add(counted[open].from)
    if (close < counted.length) {
      taken.add(counted[close].from)
    }
  }
  const result: RootContent[] = []
  const open: { block: LayoutBlock; end: Part | undefined }[] = []
  let run: PhrasingContent[] = []
  const put = (node: RootContent): void => {
    ;(open.at(-1)?.block.children ?? result).push(node)
  }
  const endRun = (): void => {
    paragraphOf(run).forEach(put)
    run = []
  }
  let previous: RootContent | undefined
  for (const part of parts) {
    const { from, tag, nodes } = part
    const isNext = from !== previous
    previous = from
    if (isNext) {
      endRun()
    }
    if (part === arriving && open.length > 0) {
      continue
    }
    if (!taken.has(from)) {
      if (isNext) {
        put(from)
      }
    } else if (tag && ends.has(part)) {
      endRun()
      const block: LayoutBlock = {
        type: 'layoutBlock',
        children: [],
        data: { hName: 'div', hProperties: layoutProperties(tag) },
        position: nodes[0].position && { ...nodes[0].position }
      }
      put(block)
      open.push({ block, end: ends.get(part) })
    } else if (tag && open.at(-1)?.end === part) {
      endRun()
      endAt(open.pop()?.block, nodes[0])
    } else if (from.type === 'paragraph') {
      run.push(...nodes)
    } else {
      nodes.forEach(put)
    }
  }
  endRun()
  for (let last = open.pop(); last; last = open.pop()) {
    endAt(last.block, last.block.children.at(-1))
  }
  return result
}

function endAt(block: LayoutBlock | undefined, last: Nodes | undefined): void {
  if (block?.position && last?.position) {
    block.position.end = last.position.end
  }
}

/** Puts what is between two layout tags into one block, wherever in the document the two are. */
export function layOutTags(node: Nodes, takesRest: boolean): void {
  if (
    node.type !== 'root' &&
    node.type !== 'blockquote' &&
    node.type !== 'list' &&
    node.type !== 'listItem' &&
    node.type !== 'footnoteDefinition'
  ) {
    return
  }
  const siblings: RootContent[] = node.children
  siblings.forEach((child) => layOutTags(child, takesRest))
  if (node.type !== 'list') {
    const laidOut = layOut(siblings, takesRest)
    siblings.length = 0
    laidOut.forEach((child) => siblings.push(child))
  }
}

function startTag(tag: LayoutTag): string {
  const { className, dataEmoji, style } = layoutProperties(tag)
  const emoji = dataEmoji ? ` data-emoji="${dataEmoji}"` : ''
  return `<div class="${className.join(' ')}"${emoji}${style ? ` style="${style}"` : ''}>`
}

/** The same for tags inside other HTML, such as the cell of a table, which no Markdown is read in. */
export function layOutTagsInHtml(html: string): string {
  if (!mentionsLayoutTag(html)) {
    return html
  }
  const parts: LayoutPart[] = []
  let read = 0
  const readTo = (end: number): void => {
    if (html.slice(read, end).trim()) {
      parts.push({ tag: null })
    }
  }
  for (const tag of readLayoutTags(html)) {
    readTo(tag.start)
    parts.push({ tag })
    read = tag.end
  }
  readTo(html.length)
  const pairs = pairLayoutTags(parts)
  const taken = new Set([...pairs.keys(), ...pairs.values()])
  let result = ''
  let copied = 0
  parts.forEach(({ tag }, index) => {
    if (tag && taken.has(index)) {
      result += html.slice(copied, tag.start) + (tag.closes ? '</div>' : startTag(tag))
      copied = tag.end
    }
  })
  return result + html.slice(copied)
}
