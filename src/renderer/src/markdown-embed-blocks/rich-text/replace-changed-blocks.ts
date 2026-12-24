import { CommandManager, type Editor } from '@tiptap/core'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { getRichMarkdownSerializationDocument } from '@/components/editor/rich-markdown/schema/rich-markdown-trailing-paragraph'
import { markdownEmbedLanguage } from '../../../../shared/markdown-embed-blocks/embed-language'
import { NEW, type DocumentBlock } from '../block-keys'
import { htmlBoxIn, leaveHtmlBox } from '../html-box-runs'
import { placesInOrder } from './places-in-order'
import { readRichEmbedTag } from './RichEmbedTag'

/** What is to be between two positions of a document instead of what is there. */
type Change = { from: number; to: number; nodes: ProseMirrorNode[] }

const isEmbed = (node: ProseMirrorNode): boolean =>
  node.type.name === 'codeBlock'
    ? node.attrs.language === 'mermaid' || markdownEmbedLanguage(node.attrs.language) !== null
    : readRichEmbedTag(node) !== null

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

const blockOf = (node: ProseMirrorNode): DocumentBlock => ({
  kind: [node.type.name, node.attrs.language ?? ''].join(' '),
  text: written(node),
  isLive: embedsIn(node).length > 0
})

/**
 * What has to change in `before`, whose content starts at `start`, for it to be `after`. Changes with
 * a page or a board between them are apart: made at once, the editor could take the one that stays
 * for what is new next to it.
 */
function changesBetween(
  before: ProseMirrorNode,
  after: ProseMirrorNode,
  start: number
): Change[][] {
  const [old, next] = [before, after].map(({ children }) => children.map(blockOf))
  const from = placesInOrder(old, next)
  const changes: Change[][] = [[]]
  let open: Change | null = null
  let [was, at] = [0, start]
  const change = (to: number, nodes: ProseMirrorNode[]): void => {
    if (!open) {
      open = { from: at, to: at, nodes: [] }
      changes.at(-1)?.push(open)
    }
    open.to = to
    open.nodes.push(...nodes)
    at = to
  }
  const removeUpTo = (place: number): void => {
    for (; was < place; was += 1) {
      change(at + before.child(was).nodeSize, [])
    }
  }
  after.children.forEach((node, index) => {
    if (from[index] === NEW) {
      change(at, [node])
      return
    }
    removeUpTo(from[index])
    const known = before.child(was)
    const end = at + known.nodeSize
    const isSame = old[was].text === next[index].text
    const inside =
      !isSame &&
      old[was].isLive &&
      !known.isTextblock &&
      !known.isAtom &&
      known.sameMarkup(node) &&
      changesBetween(known, node, at + 1)
    if (isSame || inside) {
      open = null
      if (old[was].isLive) {
        changes.push(...(inside || []), [])
      }
    } else {
      change(end, [node])
    }
    at = end
    was += 1
  })
  removeUpTo(before.childCount)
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
  // From the end, so that the places of those before it still hold.
  for (const { from, to, nodes } of changes.toReversed()) {
    const [$from, $to] = [from, to].map((place) => tr.doc.resolve(place))
    if (!$from.parent.canReplace($from.index(), $to.index(), Fragment.from(nodes))) {
      return false
    }
    tr.replaceWith(from, to, nodes)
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
  const changes = changesBetween(before, next, 0)
  leaveMovedPages(editor, changes.flat())
  const isMade = changes.toReversed().every((group) => canMake(editor, group))
  // Never half of it: what the reader types next would be saved with that.
  if (!isMade || !getRichMarkdownSerializationDocument(editor).eq(next)) {
    const { size } = editor.view.state.doc.content
    make(editor, [{ from: 0, to: size, nodes: [...next.children] }])
  }
}
