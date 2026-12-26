import { CommandManager, type Editor } from '@tiptap/core'
import { redoDepth, undoDepth } from '@tiptap/pm/history'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { getRichMarkdownSerializationDocument } from '@/components/editor/rich-markdown/schema/rich-markdown-trailing-paragraph'
import {
  readRichMarkdownSelection,
  setClampedRichMarkdownSelection
} from '@/components/editor/rich-markdown/viewport/rich-markdown-selection-restore'
import { NEW, type DocumentBlock } from '../../../../shared/markdown-embed-blocks/block-keys'
import { htmlBoxIn, leaveHtmlBox } from '../html-box-runs'
import { OthersBlocks } from './others-blocks'
import { placesInOrder } from './places-in-order'
import { isEmbedCode } from './quoted-nodes'
import { readRichEmbedTag } from './RichEmbedTag'

const NOWHERE = -1

/** What is to be between two positions of a document instead of what is there. */
type Change = { from: number; to: number; nodes: ProseMirrorNode[]; added: Set<ProseMirrorNode> }

const isEmbed = (node: ProseMirrorNode): boolean =>
  isEmbedCode(node) || readRichEmbedTag(node) !== null

const written = (node: ProseMirrorNode): string => JSON.stringify(node.toJSON())

function embedsIn(node: ProseMirrorNode): string[] {
  const embeds = isEmbed(node) ? [written(node)] : []
  node.descendants((inside) => {
    if (isEmbed(inside)) {
      embeds.push(written(inside))
    }
  })
  return embeds
}

function blockOf(node: ProseMirrorNode): DocumentBlock {
  const live = embedsIn(node)
  const isLive = live.length > 0
  return {
    kind: [node.type.name, node.attrs.language ?? ''].join(' '),
    text: written(node),
    isLive,
    live: isLive ? live.join('\n') : undefined
  }
}

/** How many blocks at the start and at the end are the same in both; one that is either goes with more. */
function sameEnds(before: ProseMirrorNode, after: ProseMirrorNode): [number, number] {
  const [last, lastAfter] = [before.childCount - 1, after.childCount - 1]
  const most = Math.min(last, lastAfter) + 1
  let [first, end] = [0, 0]
  while (first < most && before.child(first).eq(after.child(first))) {
    first += 1
  }
  while (end < most && before.child(last - end).eq(after.child(lastAfter - end))) {
    end += 1
  }
  return first < end ? [Math.min(first, most - end), end] : [first, Math.min(end, most - first)]
}

/** Which of `blocks` is at `position`, when the first one starts at `start`. */
function placeOf(position: number, blocks: readonly ProseMirrorNode[], start: number): number {
  let end = start
  return position < start ? NEW : blocks.findIndex(({ nodeSize }) => (end += nodeSize) > position)
}

/**
 * What has to change in `before`, whose content starts at `start`, for it to be `after`, without the
 * block at `held` going away. Changes with a page or a board between them are apart: made at once,
 * the editor could take the one that stays for what is new next to it.
 */
function changesBetween(
  before: ProseMirrorNode,
  after: ProseMirrorNode,
  start: number,
  held: number
): Change[][] {
  const [first, end] = sameEnds(before, after)
  const [known, wanted] = [before, after].map(({ children }) =>
    children.slice(first, children.length - end)
  )
  const [old, next] = [known, wanted].map((nodes) => nodes.map(blockOf))
  const changes: Change[][] = [[]]
  let open: Change | null = null
  let was = 0
  let at = before.children.slice(0, first).reduce((sum, { nodeSize }) => sum + nodeSize, start)
  const from = placesInOrder(old, next, placeOf(held, known, at))
  const change = (to: number, nodes: ProseMirrorNode[]): Change => {
    if (!open) {
      open = { from: at, to: at, nodes: [], added: new Set() }
      changes.at(-1)?.push(open)
    }
    open.to = to
    open.nodes.push(...nodes)
    at = to
    return open
  }
  const removeUpTo = (place: number): void => {
    for (; was < place; was += 1) {
      change(at + known[was].nodeSize, [])
    }
  }
  wanted.forEach((node, index) => {
    if (from[index] === NEW) {
      change(at, [node]).added.add(node)
      return
    }
    removeUpTo(from[index])
    const block = known[was]
    const { isLive, text } = old[was]
    const to = at + block.nodeSize
    if (
      text !== next[index].text &&
      (block.isTextblock || block.isAtom || !block.sameMarkup(node))
    ) {
      change(to, [node])
    } else {
      open = null
      const inside = text === next[index].text ? [] : changesBetween(block, node, at + 1, held)
      if (isLive) {
        changes.push(...inside, [])
      } else {
        changes.at(-1)?.push(...inside.flat())
      }
    }
    at = to
    was += 1
  })
  removeUpTo(known.length)
  return changes.filter(({ length }) => length > 0)
}

/** Pages that go to another place wait for the block that shows them there: with their own they would end. */
function leaveMovedPages({ view }: Editor, changes: readonly Change[]): void {
  const arriving = new Set(changes.flatMap(({ nodes }) => nodes.flatMap(embedsIn)))
  for (const { from, to } of changes) {
    view.state.doc.nodesBetween(from, to, (node, position) => {
      const element = isEmbed(node) && arriving.has(written(node)) && view.nodeDOM(position)
      const run = element instanceof Element ? htmlBoxIn(element) : null
      if (run) {
        leaveHtmlBox(run)
      }
    })
  }
}

/** Makes changes that lie one after the other, or says that the document cannot be like that. */
function make({ view }: Editor, changes: readonly Change[]): boolean {
  const { tr } = view.state
  const others = new OthersBlocks(tr)
  // From the end, so that the places of those before it still hold.
  for (const { from, to, nodes, added } of changes.toReversed()) {
    const [$from, $to] = [from, to].map((place) => tr.doc.resolve(place))
    if (!$from.parent.canReplace($from.index(), $to.index(), Fragment.from(nodes))) {
      return false
    }
    tr.replaceWith(from, to, nodes)
    let at = from
    for (const node of nodes) {
      if (added.has(node)) {
        others.add(at)
      }
      at += node.nodeSize
    }
  }
  if (undoDepth(view.state) + redoDepth(view.state) > 0) {
    others.tell()
  }
  view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
  return true
}

function canMake(editor: Editor, changes: readonly Change[]): boolean {
  try {
    return make(editor, changes)
  } catch (error) {
    console.error('[markdown-embed-blocks] failed to replace only what has changed', error)
    return false
  }
}

/**
 * Makes `markdown`, written by somebody else, the document of the editor. Only what differs is
 * replaced: the other blocks stay the ones they are, and pages in them run on.
 */
export function replaceChangedBlocks(editor: Editor, markdown: string): void {
  const { state } = editor.view
  const { tr } = state
  new CommandManager({ editor })
    .createChain(tr)
    .setContent(markdown, { contentType: 'markdown', emitUpdate: false })
    .run()
  const next = tr.doc
  // The empty line to click at below the last block is the editor's own, and stays where it is needed.
  const before =
    next.lastChild?.type.name === 'paragraph'
      ? state.doc
      : getRichMarkdownSerializationDocument(editor)
  // A page that the reader has over the whole window would leave it if it were to move.
  const filling = editor.view.dom.querySelector('[popover][data-state="open"]')
  const held = filling ? editor.view.posAtDOM(filling, 0) : NOWHERE
  const changes = changesBetween(before, next, 0, held)
  const selection = readRichMarkdownSelection(editor)
  leaveMovedPages(editor, changes.flat())
  const isMade = changes.toReversed().every((group) => canMake(editor, group))
  // Never half of it: what the reader types next would be saved with that.
  if (!isMade || !getRichMarkdownSerializationDocument(editor).eq(next)) {
    const { size } = editor.view.state.doc.content
    make(editor, [{ from: 0, to: size, nodes: [...next.children], added: new Set() }])
    // Nothing the caret was next to is left to go along with.
    setClampedRichMarkdownSelection(editor, selection)
  }
}
