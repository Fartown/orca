import type { Html, Nodes, Parent, PhrasingContent, RootContent } from 'mdast'
import {
  isUnfinishedLayoutTag,
  pairLayoutTags,
  readLayoutTags,
  withoutLayoutTags,
  type LayoutPart,
  type LayoutTag
} from './layout-tag'
import { isBlankRun, paragraphOf } from './paragraph-run'

/** What stands for a callout, a grid or a column, and takes the blocks between its tags in. */
type LaidOut = Parent & RootContent
type Point = NonNullable<Html['position']>['start']
type Layout = {
  /** Lets a tag that starts a line wait for its end; one inside a sentence is only a name. */
  takesRest: boolean
  /** Whether HTML with more in it than tags comes apart at them. */
  splitsHtml?: boolean
  makeBlock: (tag: LayoutTag) => LaidOut
}

/** Whether there are blocks in `node`, and not words. */
export const holdsBlocks = (node: Nodes): node is Nodes & Parent =>
  'children' in node &&
  node.type !== 'paragraph' &&
  node.type !== 'heading' &&
  node.type !== 'table'

const isOnlyTags = (node: Nodes): boolean =>
  node.type === 'html' && !withoutLayoutTags(node.value).trim()

type Part = LayoutPart & {
  /** The block the part was read from, which stays as it is when none of its tags count. */
  from: RootContent
  /** What the part is when it was only a piece of that block. */
  nodes: PhrasingContent[]
}

function pieceOf(html: Html, start: number, end: number): Html {
  const from = html.position?.start
  const point = ({ line, column, offset }: Point, by: number): Point => ({
    line,
    column: column + by,
    offset: offset === undefined ? undefined : offset + by
  })
  return {
    type: 'html',
    value: html.value.slice(start, end),
    position: from && { start: point(from, start), end: point(from, end) }
  }
}

const tagOf = (node: PhrasingContent): LayoutTag | undefined =>
  node.type === 'html' ? readLayoutTags(node.value)[0] : undefined

/** Whether a line starts behind `node`, in front of which one does if `isStart`. */
const endsAtLineStart = (node: PhrasingContent, isStart: boolean): boolean =>
  node.type === 'break' ||
  (node.type === 'text' && (isStart ? /(?:^|\n)[ \t]*$/ : /\n[ \t]*$/).test(node.value))

function partsOfHtml(html: Html, { takesRest, splitsHtml }: Layout): Part[] {
  const tags = readLayoutTags(html.value)
  if (tags.length === 0 || !(isOnlyTags(html) || splitsHtml)) {
    return [{ tag: null, from: html, nodes: [] }]
  }
  const parts: Part[] = []
  let read = 0
  const readTo = (end: number): void => {
    if (html.value.slice(read, end).trim()) {
      parts.push({ tag: null, from: html, nodes: [pieceOf(html, read, end)] })
    }
  }
  for (const tag of tags) {
    readTo(tag.start)
    read = tag.end
    parts.push({
      tag,
      isOpenEnded: takesRest && (isOnlyTags(html) || tag.attributes.size > 0),
      from: html,
      nodes: [pieceOf(html, tag.start, tag.end)]
    })
  }
  readTo(html.value.length)
  return parts
}

function partsOf(block: RootContent, layout: Layout): Part[] {
  if (block.type === 'html') {
    return partsOfHtml(block, layout)
  }
  if (block.type !== 'paragraph' || !block.children.some(tagOf)) {
    return [{ tag: null, from: block, nodes: [] }]
  }
  const parts: Part[] = []
  let isOpenEnded = layout.takesRest && (tagOf(block.children[0])?.attributes.size ?? 0) > 0
  let isLineStart = true
  for (const node of block.children) {
    const named = tagOf(node)
    // In the middle of a sentence it is only a name.
    const tag: LayoutTag | undefined = named?.closes || isLineStart ? named : undefined
    isLineStart = tag !== undefined || endsAtLineStart(node, isLineStart)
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

function layOut(children: readonly RootContent[], layout: Layout): RootContent[] {
  const parts = children.flatMap((child) => partsOf(child, layout))
  const last = parts.at(-1)
  const arriving = layout.takesRest && last && !last.tag && isTagArriving(last) ? last : null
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
  const open: { block: LaidOut; end: Part | undefined }[] = []
  let run: PhrasingContent[] = []
  const put = (node: RootContent): void => {
    const into: RootContent[] = open.at(-1)?.block.children ?? result
    into.push(node)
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
      if (isNext && !isOnlyTags(from)) {
        put(from)
      }
    } else if (tag && ends.has(part)) {
      endRun()
      const block = layout.makeBlock(tag)
      block.position = nodes[0].position && { ...nodes[0].position }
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

function endAt(block: LaidOut | undefined, last: Nodes | undefined): void {
  if (block?.position && last?.position) {
    block.position.end = last.position.end
  }
}

/** Puts what is between two layout tags into one block, wherever in the document the two are. */
export function layOutTags(node: Nodes, layout: Layout): void {
  if (!holdsBlocks(node)) {
    return
  }
  const siblings: RootContent[] = node.children
  siblings.forEach((child) => layOutTags(child, layout))
  if (node.type !== 'list') {
    const laidOut = layOut(siblings, layout)
    siblings.length = 0
    laidOut.forEach((child) => siblings.push(child))
  }
}
