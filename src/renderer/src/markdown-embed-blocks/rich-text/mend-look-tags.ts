import { Fragment, Slice, type Node, type ResolvedPos } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { Mapping, StepMap } from '@tiptap/pm/transform'
import { forEachLooks, hasContentBetween, looksOf, type LookTag } from './look-tags'

/** Where `before` is not what `after` is, with what is beside it. */
function changedRange(before: Node, after: Node): { from: number; to: number } | null {
  const start = before.content.findDiffStart(after.content)
  const end = before.content.findDiffEnd(after.content)?.a
  return start === null || end === undefined
    ? null
    : {
        from: Math.max(0, Math.min(start, end) - 1),
        to: Math.min(before.content.size, Math.max(start, end) + 1)
      }
}

/** What the edits do to a place, all in one where each is before the last, as replacing all makes them. */
function joinMaps(maps: readonly StepMap[]): Mapping | StepMap {
  const joined: number[][] = []
  let lowest = Infinity
  for (const map of maps) {
    const ranges: number[] = []
    let isBefore = true
    map.forEach((from, to, newFrom, newTo) => {
      isBefore &&= to < lowest
      ranges.push(from, to - from, newTo - newFrom)
    })
    if (!isBefore) {
      return new Mapping([...maps])
    }
    if (ranges.length > 0) {
      // Something put in where another edit ends would come after it.
      lowest = ranges[0] + (ranges[1] > 0 ? 1 : 0)
      joined.push(ranges)
    }
  }
  return new StepMap(joined.toReversed().flat())
}

/** Where a tag is after an edit; null when it was deleted. */
function placeAfter(map: Mapping | StepMap, pos: number, { nodeSize }: Node): number | null {
  const [from, to] = [map.map(pos, 1), map.map(pos + nodeSize, -1)]
  return to - from === nodeSize ? from : null
}

/** The start tag of the pair that a tag belongs to, and those of the pairs around that. */
function openedAround({ parent, parentOffset }: ResolvedPos): Node[] {
  const { looks, byTag } = looksOf(parent)
  const own = byTag.get(parentOffset)
  return looks.flatMap(({ open, close }) =>
    own && open.from <= own.open.from && close.from >= own.close.from ? [open.node] : []
  )
}

function hasSameLook($one: ResolvedPos, $other: ResolvedPos): boolean {
  const [own, others] = [openedAround($one), openedAround($other)]
  return own.length === others.length && own.every((node, index) => node.eq(others[index]))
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
  const changed = changedRange(before.doc, doc)
  if (!changed) {
    return tr
  }
  const map = joinMaps(transactions.flatMap((transaction) => transaction.mapping.maps))
  const back = map.invert()

  /** Whether a tag is in a pair again, and not in one with half of a pair that looks different. */
  const isPaired = ($was: ResolvedPos, $now: ResolvedPos): boolean => {
    const pair = looksOf($now.parent).byTag.get($now.parentOffset)
    if (!pair) {
      return false
    }
    const other = pair.open.from === $now.parentOffset ? pair.close : pair.open
    const otherWas = placeAfter(back, $now.start() + other.from, other.node)
    // One that came with the edit is what the edit is about.
    return otherWas === null || hasSameLook($was, before.doc.resolve(otherWas))
  }

  const remove = ({ node }: LookTag, at: number): void => {
    const now = tr.mapping.map(at)
    tr.delete(now, now + node.nodeSize)
  }

  /** `at` is where the tag is now, `was` where the other one was, and `otherAt` where that is now. */
  const mend = (
    tag: LookTag,
    at: number,
    other: LookTag,
    was: number,
    otherAt: number | null
  ): void => {
    const $at = doc.resolve(at)
    const isStart = tag.from < other.from
    if (isPaired(before.doc.resolve(was + tag.from - other.from), $at)) {
      return
    }
    const [first, second] = [-1, 1].map((side) => map.map(was, side))
    // What was typed over the other tag looks like the text before it.
    const isInline = doc.resolve(first).sameParent(doc.resolve(second))
    const far = otherAt ?? (isStart && !isInline ? first : second)
    const near = isStart ? at + tag.node.nodeSize : at
    const isSameBlock = far >= $at.start() && far <= $at.end()
    const [from, to] = [near, isSameBlock ? far : isStart ? $at.end() : $at.start()].toSorted(
      (one, two) => one - two
    )
    const hasContent = hasContentBetween($at.parent, from - $at.start(), to - $at.start())
    if (hasContent && tag.node.isInline) {
      tr.insert(tr.mapping.map(isStart ? to : from, isStart ? -1 : 1), other.node)
    } else if (!hasContent || otherAt === null) {
      remove(tag, at)
    }
  }

  forEachLooks(
    before.doc,
    ({ looks }, start) => {
      // The outer pair first: what an inner one lacks goes inside it.
      for (const { open, close } of looks.toReversed()) {
        const [openAt, closeAt] = [open, close].map(({ node, from }) =>
          placeAfter(map, start + from, node)
        )
        const $open = openAt === null ? null : doc.resolve(openAt)
        if ($open && openAt !== null && closeAt !== null && $open.end() >= closeAt) {
          const within = [openAt + open.node.nodeSize, closeAt].map((at) => at - $open.start())
          if (!hasContentBetween($open.parent, within[0], within[1])) {
            remove(open, openAt)
            remove(close, closeAt)
          }
          continue
        }
        if (openAt !== null) {
          mend(open, openAt, close, start + close.from, closeAt)
        }
        if (closeAt !== null) {
          mend(close, closeAt, open, start + open.from, openAt)
        }
      }
    },
    changed.from,
    changed.to
  )
  return tr
}

/** What is copied from `doc`, without the tags whose other half is not in it. */
export function withoutCutLookTags(doc: Node, slice: Slice): Slice {
  const paired = new Set<Node>()
  forEachLooks(doc, ({ looks }) =>
    looks.forEach(({ open, close }) => paired.add(open.node).add(close.node))
  )
  const strip = (content: Fragment): Fragment => {
    const { byTag } = looksOf(content)
    const kept: Node[] = []
    content.forEach((node, offset) => {
      if (byTag.has(offset) || !paired.has(node)) {
        kept.push(node.isLeaf ? node : node.copy(strip(node.content)))
      }
    })
    return Fragment.from(kept)
  }
  return paired.size === 0 ? slice : new Slice(strip(slice.content), slice.openStart, slice.openEnd)
}
