import { Fragment, Slice, type Node } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
import {
  forEachLooks,
  hasContentBetween,
  isLookTagBeside,
  looksOf,
  type LookTag
} from './look-tags'

/** What of the document before them `transactions` have changed. */
function changedRange(transactions: readonly Transaction[]): { from: number; to: number } {
  const mapping = new Mapping()
  let [from, to] = [Infinity, 0]
  for (const map of transactions.flatMap((transaction) => transaction.mapping.maps)) {
    const back = mapping.invert()
    map.forEach((start, end) => {
      from = Math.min(from, back.map(start, -1))
      to = Math.max(to, back.map(end, 1))
    })
    mapping.appendMap(map)
  }
  return { from, to }
}

/**
 * A pair of tags stands for how the text between them looks. An edit that takes one of the two, or
 * that puts them in two blocks, leaves text that still looks so: each half gets the tag it lacks. A
 * tag goes when no text is left beside it.
 */
export function mendLookTags(
  transactions: readonly Transaction[],
  before: EditorState,
  { doc, tr }: EditorState
): Transaction {
  const mapping = new Mapping(transactions.flatMap((transaction) => transaction.mapping.maps))
  const place = ({ node }: LookTag, pos: number): number | null => {
    const [now, end] = [mapping.map(pos, 1), mapping.map(pos + node.nodeSize, -1)]
    return end - now === node.nodeSize && doc.nodeAt(now)?.eq(node) ? now : null
  }
  const mend = (tag: LookTag, pos: number, other: LookTag, otherPos: number, step: 1 | -1) => {
    const at = place(tag, pos)
    if (at === null || isLookTagBeside(doc.resolve(at), 1)) {
      return
    }
    const $at = doc.resolve(at)
    const otherAt = place(other, otherPos)
    const near = step > 0 ? at + tag.node.nodeSize : at
    const block = step > 0 ? $at.end() : $at.start()
    const far = otherAt ?? mapping.map(otherPos, -step)
    const isSameBlock = far >= $at.start() && far <= $at.end()
    const [from, to] = [near, isSameBlock ? far : block].toSorted((one, two) => one - two)
    const start = $at.start()
    const hasContent = hasContentBetween($at.parent, from - start, to - start)
    if (hasContent && tag.node.isInline) {
      tr.insert(tr.mapping.map(step > 0 ? to : from, -step), other.node)
    } else if (!hasContent || otherAt === null) {
      const now = tr.mapping.map(at)
      tr.delete(now, now + tag.node.nodeSize)
    }
  }
  const { from, to } = changedRange(transactions)
  if (from <= to) {
    forEachLooks(
      before.doc,
      ({ looks }, start) => {
        // The outer pair first: what an inner one lacks goes inside it.
        for (const { open, close } of looks.toReversed()) {
          const [opening, closing] = [start + open.from, start + close.from]
          mend(open, opening, close, closing, 1)
          mend(close, closing, open, opening, -1)
        }
      },
      from,
      to
    )
  }
  return tr
}

/** What is copied from `doc`, without the tags whose other half is not in it. */
export function withoutCutLookTags(doc: Node, slice: Slice): Slice {
  const paired = new Set<Node>()
  forEachLooks(doc, ({ looks }) =>
    looks.forEach(({ open, close }) => paired.add(open.node).add(close.node))
  )
  const strip = (content: Fragment): Fragment => {
    const { hidden } = looksOf(content)
    const kept: Node[] = []
    content.forEach((node, offset) => {
      if (hidden.has(offset) || !paired.has(node)) {
        kept.push(node.isLeaf ? node : node.copy(strip(node.content)))
      }
    })
    return Fragment.from(kept)
  }
  return paired.size === 0 ? slice : new Slice(strip(slice.content), slice.openStart, slice.openEnd)
}
