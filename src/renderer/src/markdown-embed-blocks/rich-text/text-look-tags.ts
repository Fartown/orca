import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Plugin, Selection, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { forEachLooks, isLookTagBeside, type Look } from './look-tags'
import { mendLookTags, withoutCutLookTags } from './mend-look-tags'

const STEPS: Partial<Record<string, 1 | -1>> = {
  ArrowLeft: -1,
  Backspace: -1,
  ArrowRight: 1,
  Delete: 1
}

/** As all the looks around it have it: of two that differ, the inner one, which is the last. */
function mergeLooks(around: readonly Look['shown'][]): Look['shown'] {
  const classes = around.flatMap((shown) => shown.class ?? [])
  return {
    ...(classes.length > 0 && { class: classes.join(' ') }),
    style: around.map(({ style }) => style).join(';')
  }
}

function decorate(doc: Node): DecorationSet {
  const decorations: Decoration[] = []
  forEachLooks(doc, ({ looks }, start, parent) => {
    const tags = looks
      .flatMap(({ shown, open, close }) => [
        { ...open, shown },
        { ...close, shown: null }
      ])
      .toSorted((one, other) => one.from - other.from)
    const around: Look['shown'][] = []
    let last = 0
    for (const { node, from, to, shown } of tags) {
      decorations.push(Decoration.node(start + from, start + to, { style: 'display: none' }))
      if (around.length > 0 && last < from) {
        const look = mergeLooks(around)
        const showBlock = (block: Node, pos: number): boolean => {
          decorations.push(Decoration.node(pos, pos + block.nodeSize, look))
          return false
        }
        if (node.isInline) {
          decorations.push(Decoration.inline(start + last, start + from, look))
        } else {
          parent.nodesBetween(last, from, showBlock, start)
        }
      }
      if (shown) {
        around.push(shown)
      } else {
        around.pop()
      }
      last = to
    }
  })
  return DecorationSet.create(doc, decorations)
}

const characters = new Intl.Segmenter('en', { granularity: 'grapheme' })

/** The end of the character, or of whatever else is beside `$pos`; its own place where nothing is. */
function pastNeighbor($pos: ResolvedPos, step: 1 | -1): number {
  const node = step < 0 ? $pos.nodeBefore : $pos.nodeAfter
  const text = node?.text
  const size = text
    ? characters.segment(text).containing(step < 0 ? text.length - 1 : 0)?.segment.length
    : node?.nodeSize
  return $pos.pos + step * (size ?? 0)
}

/**
 * Takes the caret over the tags it is beside, which cannot be seen, before the key does its work.
 * The browser would delete them along with the character next to them.
 */
function stepOverTags({ state, dispatch }: EditorView, event: KeyboardEvent): boolean {
  const { doc, selection } = state
  const step = STEPS[event.key]
  if (
    !step ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.isComposing ||
    !(selection instanceof TextSelection) ||
    !selection.empty
  ) {
    return false
  }
  let $pos = selection.$from
  while (isLookTagBeside($pos, step)) {
    $pos = doc.resolve(pastNeighbor($pos, step))
  }
  const isPastTag = $pos.pos !== selection.from
  if (!isPastTag && !isLookTagBeside($pos, step < 0 ? 1 : -1)) {
    return false
  }
  const next = pastNeighbor($pos, step)
  if (/^(?:Backspace|Delete)$/.test(event.key) && next !== $pos.pos) {
    dispatch(state.tr.delete(Math.min($pos.pos, next), Math.max($pos.pos, next)).scrollIntoView())
    return true
  }
  if (isPastTag) {
    dispatch(state.tr.setSelection(new TextSelection($pos)))
  }
  return false
}

/** Shows text the way the tags around it say, without the tags, which the document keeps as written. */
export const textLookTags = (): Plugin<DecorationSet> =>
  new Plugin<DecorationSet>({
    state: {
      init: (_config, { doc }) => decorate(doc),
      apply: (transaction, decorations) =>
        transaction.docChanged ? decorate(transaction.doc) : decorations
    },
    props: {
      decorations(state) {
        return this.getState(state)
      },
      handleKeyDown: stepOverTags,
      transformCopied: (slice, { state }) => withoutCutLookTags(state.doc, slice)
    },
    appendTransaction(transactions, before, after) {
      const isEdit =
        this.getState(before) !== DecorationSet.empty &&
        transactions.some(({ docChanged }) => docChanged) &&
        transactions.every((transaction) => transaction.getMeta('addToHistory') !== false)
      const tr = isEdit ? mendLookTags(transactions, before, after) : after.tr
      const { selection } = after
      if (
        !tr.docChanged &&
        selection instanceof NodeSelection &&
        isLookTagBeside(selection.$from, 1)
      ) {
        const step = selection.from < before.selection.from ? -1 : 1
        const from = after.doc.resolve(step < 0 ? selection.from : selection.to)
        tr.setSelection(Selection.findFrom(from, step, true) ?? Selection.near(from, -step))
      }
      return tr.docChanged || tr.selectionSet ? tr : null
    }
  })
