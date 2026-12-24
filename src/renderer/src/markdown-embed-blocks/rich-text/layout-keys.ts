import { isHistoryTransaction } from '@tiptap/pm/history'
import { Slice, type Node, type ResolvedPos } from '@tiptap/pm/model'
import {
  NodeSelection,
  Plugin,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction
} from '@tiptap/pm/state'
import { Mapping, ReplaceAroundStep } from '@tiptap/pm/transform'
import { looksOf } from './look-tags'

const isGrid = (node: Node | null | undefined): boolean => node?.type.name === 'columnsBlock'
const isColumn = (node: Node | null | undefined): boolean => node?.type.name === 'columnBlock'
const isCallout = (node: Node | null | undefined): boolean => node?.type.name === 'calloutBlock'

/** Whether only tags that cannot be seen are before the caret in its line of text. */
function isAtStart({ parent, parentOffset }: ResolvedPos): boolean {
  let offset = 0
  while (offset < parentOffset && looksOf(parent).byTag.has(offset)) {
    offset += 1
  }
  return offset === parentOffset
}

/** Where the text at the end of `node` ends, when more text can be put there. */
function endOfText(node: Node, end: number): number | null {
  let [last, at] = [node, end]
  while (!last.isTextblock) {
    if (!last.lastChild || (last.type.spec.isolating && !isGrid(last) && !isColumn(last))) {
      return null
    }
    last = last.lastChild
    at -= 1
  }
  return last.type.spec.code ? null : at - 1
}

/** Puts the line of text the caret is in behind the text that ends at `end`. */
function joinTextTo(state: EditorState, end: number | null): Transaction | null {
  const { $from } = state.selection
  if (end === null || $from.parent.type.spec.code) {
    return null
  }
  const { parent } = state.doc.resolve(end)
  if (!parent.type.validContent(parent.content.append($from.parent.content))) {
    return null
  }
  const tr = state.tr.insert(end, $from.parent.content)
  const [from, to] = [$from.before(), $from.after()].map((pos) => tr.mapping.map(pos))
  tr.delete(from, to)
  return tr.setSelection(TextSelection.create(tr.doc, end))
}

/**
 * What the Backspace key does in front of a line of text as Feishu has it: next to a callout it first
 * selects the callout, and next to a column the text goes on in the one before.
 */
function deleteBackward(state: EditorState): Transaction | null {
  const { $from } = state.selection
  const { depth, parent: line } = $from
  const container = $from.node(depth - 1)
  const index = $from.index(depth - 1)
  if (index > 0) {
    const before = container.child(index - 1)
    return isGrid(before) ? joinTextTo(state, endOfText(before, $from.before())) : null
  }
  if (!isCallout(container) && !isColumn(container)) {
    return null
  }
  const { paragraph } = state.schema.nodes
  if (line.content.size === 0 && line.type !== paragraph) {
    return state.tr.setBlockType($from.pos, $from.pos, paragraph)
  }
  const at = $from.before(depth - 1)
  const isEmpty = line.content.size === 0 && container.childCount === 1
  if (isCallout(container)) {
    return line.content.size === 0 && !isEmpty
      ? state.tr.delete($from.before(), $from.after())
      : state.tr.setSelection(NodeSelection.create(state.doc, at))
  }
  const [grid, column] = [$from.node(depth - 2), $from.index(depth - 2)]
  if (isEmpty) {
    const start = $from.before(depth - 2)
    const tr =
      grid.childCount === 1
        ? state.tr.replaceWith(start, start + grid.nodeSize, line)
        : state.tr.delete(at, at + container.nodeSize)
    const $at = tr.doc.resolve(grid.childCount === 1 ? start : at)
    return tr.setSelection(Selection.near($at, column > 0 ? -1 : 1))
  }
  if (column > 0) {
    return joinTextTo(state, endOfText(grid.child(column - 1), at))
  }
  const beforeGrid = state.doc.resolve($from.before(depth - 2))
  return beforeGrid.nodeBefore
    ? joinTextTo(state, endOfText(beforeGrid.nodeBefore, beforeGrid.pos))
    : null
}

const SHARE = /(\swidth(?:-ratio)?\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s"'>]+)/gi

const hasShare = (open: string): boolean => open.search(SHARE) !== -1

const withShare = (open: string, count: number): string =>
  (hasShare(open) ? open : open.replace(/<column/i, '$& width-ratio=""')).replace(
    SHARE,
    (_written, name: string) =>
      `${name}"${/ratio/i.test(name) ? (1 / count).toFixed(6) : Math.round(100 / count)}"`
  )

/** The grids an edit took columns out of, by their places after it. */
function findShrunkGrids(maps: Mapping, before: Node, after: Node): number[] {
  const back = maps.invert()
  const found = new Set<number>()
  maps.maps.forEach((map, index) => {
    const rest = maps.slice(index + 1)
    map.forEach((_from, _to, from, to) =>
      after.nodesBetween(rest.map(from, -1), rest.map(to, 1), (node, pos) => {
        if (isGrid(node)) {
          const was = before.nodeAt(back.map(pos))
          if (was && isGrid(was) && node.childCount < was.childCount) {
            found.add(pos)
          }
        }
        return !node.isTextblock
      })
    )
  })
  return [...found].toSorted((one, other) => other - one)
}

/** What is copied out of a callout or a column, without the box it is in. */
function withoutBox(slice: Slice): Slice {
  const { firstChild, childCount } = slice.content
  const isBox =
    isCallout(firstChild) ||
    isColumn(firstChild) ||
    (isGrid(firstChild) && firstChild?.childCount === 1)
  return firstChild && childCount === 1 && isBox && slice.openStart > 0 && slice.openEnd > 0
    ? withoutBox(new Slice(firstChild.content, slice.openStart - 1, slice.openEnd - 1))
    : slice
}

/** The keys that work differently in callouts and columns, and grids of which a column is deleted. */
export const layoutKeys = (): Plugin =>
  new Plugin({
    props: {
      handleKeyDown({ state, dispatch }, event) {
        const { selection } = state
        const tr =
          event.key === 'Backspace' &&
          !event.isComposing &&
          selection instanceof TextSelection &&
          selection.empty &&
          isAtStart(selection.$from)
            ? deleteBackward(state)
            : null
        if (tr) {
          dispatch(tr.scrollIntoView())
        }
        return tr !== null
      },
      transformCopied: withoutBox
    },
    appendTransaction(transactions, before, { doc, tr }) {
      const isEdit =
        transactions.some(({ docChanged }) => docChanged) &&
        transactions.every(
          (transaction) =>
            transaction.getMeta('addToHistory') !== false && !isHistoryTransaction(transaction)
        )
      if (!isEdit) {
        return null
      }
      const maps = new Mapping(transactions.flatMap((transaction) => transaction.mapping.maps))
      for (const pos of findShrunkGrids(maps, before.doc, doc)) {
        const grid = tr.doc.nodeAt(pos)
        if (grid?.childCount === 1) {
          const end = pos + grid.nodeSize
          tr.step(new ReplaceAroundStep(pos, end, pos + 2, end - 2, Slice.empty, 0, true))
        } else if (grid?.children.some(({ attrs }) => hasShare(String(attrs.open)))) {
          grid.forEach((column, offset) => {
            const open = withShare(String(column.attrs.open), grid.childCount)
            if (open !== column.attrs.open) {
              tr.setNodeAttribute(pos + 1 + offset, 'open', open)
            }
          })
        }
      }
      return tr.docChanged ? tr : null
    }
  })
