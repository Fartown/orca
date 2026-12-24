import type { Node } from '@tiptap/pm/model'
import {
  NodeSelection,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type EditorState
} from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { readTextColors } from '../../../../shared/markdown-embed-blocks/text-colors'

type Span = { from: number; to: number }
type Tag = Span & { name: string; css: string | null; closes: boolean }
type Look = { css: string; open: Tag; close: Tag }
type Looks = { looks: Look[]; alone: Span[] }

const TAG = /^\s*<(\/?)(ins|u|span|div)\b([^>]*)>\s*$/i
const STEPS: Partial<Record<string, 1 | -1>> = {
  ArrowLeft: -1,
  Backspace: -1,
  ArrowRight: 1,
  Delete: 1
}

function readTag(node: Node, from: number): Tag | null {
  const isBlock = node.type.name === 'rawMarkdownHtmlBlock'
  if (!isBlock && node.type.name !== 'rawMarkdownHtmlInline') {
    return null
  }
  const [, slash, written = '', attributes = ''] = TAG.exec(String(node.attrs.value)) ?? []
  const name = written.toLowerCase()
  if (!name || (name === 'div') !== isBlock) {
    return null
  }
  const align = /\salign=["']?(left|center|right)\b/i.exec(attributes)?.[1]
  const style = /\sstyle="([^"]*)"/i.exec(attributes)?.[1]
  const css =
    name === 'div'
      ? align && `text-align: ${align}`
      : name === 'span'
        ? style && readTextColors(style)
        : 'text-decoration: underline'
  return { name, css: css || null, closes: slash === '/', from, to: from + node.nodeSize }
}

const known = new WeakMap<Node, Looks>()

/** The tags among the children of `parent` that change how what is between them looks. */
function looksOf(parent: Node): Looks {
  const found = known.get(parent)
  if (found) {
    return found
  }
  const looks: Look[] = []
  const alone: Span[] = []
  const open: Tag[] = []
  parent.forEach((child, offset) => {
    const tag = readTag(child, offset)
    if (!tag?.closes) {
      return void (tag && open.push(tag))
    }
    const at = open.findLastIndex(({ name }) => name === tag.name)
    if (at === -1) {
      return void alone.push(tag)
    }
    const [opening, ...inside] = open.splice(at)
    alone.push(...inside.filter(({ css }) => css))
    if (opening.css && opening.to === tag.from) {
      alone.push(opening, tag)
    } else if (opening.css) {
      looks.push({ css: opening.css, open: opening, close: tag })
    }
  })
  alone.push(...open.filter(({ css }) => css))
  const result = { looks, alone }
  known.set(parent, result)
  return result
}

function forEachParent(doc: Node, visit: (looks: Looks, start: number) => void): void {
  visit(looksOf(doc), 0)
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      visit(looksOf(node), pos + 1)
    }
    return !node.isTextblock
  })
}

function decorate(doc: Node): DecorationSet {
  const decorations: Decoration[] = []
  forEachParent(doc, ({ looks }, start) => {
    for (const { css, open, close } of looks) {
      for (const { from, to } of [open, close]) {
        const hidden = { style: 'display: none' }
        decorations.push(Decoration.node(start + from, start + to, hidden, { isTag: true }))
      }
      if (open.name !== 'div') {
        decorations.push(Decoration.inline(start + open.to, start + close.from, { style: css }))
        continue
      }
      doc.nodesBetween(open.to, close.from, (node, pos) => {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { style: css }))
        return false
      })
    }
  })
  return DecorationSet.create(doc, decorations)
}

const key = new PluginKey<DecorationSet>('textLookTags')

const tagAt = (state: EditorState, from: number, to: number): boolean =>
  key
    .getState(state)
    ?.find(from, to, (spec) => spec.isTag)
    .some((tag) => tag.from === from && tag.to === to) ?? false

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** The end of what is beside `pos`; `pos` itself where there is nothing. */
function beside(state: EditorState, pos: number, step: 1 | -1): number {
  const $pos = state.doc.resolve(pos)
  const node = step < 0 ? $pos.nodeBefore : $pos.nodeAfter
  if (!node?.isText) {
    return pos + step * (node?.nodeSize ?? 0)
  }
  const parts = [...characters.segment(node.text ?? '')]
  return pos + step * (parts.at(step < 0 ? -1 : 0)?.segment.length ?? 0)
}

const isTagBetween = (state: EditorState, one: number, other: number): boolean =>
  one !== other && tagAt(state, Math.min(one, other), Math.max(one, other))

/**
 * Takes the caret over the tags it is beside, which cannot be seen, before the key does its work.
 * The browser would delete them along with the character next to them.
 */
function stepOverTags(view: EditorView, event: KeyboardEvent): boolean {
  const { state } = view
  const { selection } = state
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
  const start = selection.from
  let pos = start
  while (isTagBetween(state, pos, beside(state, pos, step))) {
    pos = beside(state, pos, step)
  }
  const isBesideTag =
    pos !== start || isTagBetween(state, pos, beside(state, pos, step < 0 ? 1 : -1))
  const next = beside(state, pos, step)
  if (isBesideTag && /^(?:Backspace|Delete)$/.test(event.key) && next !== pos) {
    view.dispatch(state.tr.delete(Math.min(pos, next), Math.max(pos, next)).scrollIntoView())
    return true
  }
  if (pos !== start) {
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)))
  }
  return false
}

/** The tags that have lost, or never had, the other one of their pair, or anything between them. */
function tagsAlone(doc: Node): Span[] {
  const spans: Span[] = []
  forEachParent(doc, ({ alone }, start) =>
    spans.push(...alone.map(({ from, to }) => ({ from: start + from, to: start + to })))
  )
  return spans
}

/**
 * Shows text the way the tags around it say, without the tags. The document keeps them as they are
 * written: an edit that takes one of a pair takes the other one too.
 */
export const textLookTags = (): Plugin<DecorationSet> =>
  new Plugin<DecorationSet>({
    key,
    state: {
      init: (_config, { doc }) => decorate(doc),
      apply: (transaction, decorations) =>
        transaction.docChanged ? decorate(transaction.doc) : decorations
    },
    props: {
      decorations: (state) => key.getState(state),
      handleKeyDown: stepOverTags
    },
    appendTransaction(transactions, before, after) {
      const isEdit =
        transactions.some(({ docChanged }) => docChanged) &&
        transactions.every((transaction) => transaction.getMeta('addToHistory') !== false)
      const { selection, tr } = after
      if (isEdit) {
        const kept = new Set(
          tagsAlone(before.doc).map(({ from }) =>
            transactions.reduce((pos, { mapping }) => mapping.map(pos), from)
          )
        )
        for (const { from, to } of tagsAlone(after.doc).toSorted((a, b) => b.from - a.from)) {
          if (!kept.has(from)) {
            tr.delete(from, to)
          }
        }
      }
      if (
        !tr.docChanged &&
        selection instanceof NodeSelection &&
        tagAt(after, selection.from, selection.to)
      ) {
        const step = selection.from < before.selection.from ? -1 : 1
        const from = after.doc.resolve(step < 0 ? selection.from : selection.to)
        tr.setSelection(Selection.findFrom(from, step, true) ?? Selection.near(from, -step))
      }
      return tr.docChanged || tr.selectionSet ? tr : null
    }
  })
