import type React from 'react'
import { cloneElement, Fragment, isValidElement, useState } from 'react'
import type { Element, Root, RootContent, Text } from 'hast'
import Markdown, { type Components, type Options } from 'react-markdown'
import { renderMarkdownPreviewTree } from '@/components/editor/markdown-preview/render-tree/markdown-preview-render-tree'
import { shallow } from '@/store/shallow'
import { keepBlockKeys, type KeyedBlock } from '../../../shared/markdown-embed-blocks/block-keys'
import { documentBlock, isLive } from './document-blocks'

/** A block, and the ones in it when there is something among them that the reader uses. */
type KeptBlock = KeyedBlock & { inside: KeptBlock[] | null }
/** A document, or a part of one, as React elements and as the tree they were made from. */
type Drawing = { element: React.ReactNode; tree: Root }
type WithChildren = { children?: React.ReactNode }

const isDrawn = (node: RootContent): node is Element | Text =>
  node.type === 'element' || node.type === 'text'

/** Gives what the children of a node were drawn as the keys the same ones had `before`. */
function withKeptKeys(
  parent: { children: readonly RootContent[] },
  drawn: React.ReactNode,
  before: readonly KeptBlock[] | null,
  newKey: () => string
): { children: React.ReactNode; blocks: KeptBlock[] } | null {
  const nodes = parent.children.filter(isDrawn)
  const children: React.ReactNode[] = Array.isArray(drawn) ? drawn : [drawn]
  // Whitespace in a table is left out, for one.
  if (nodes.length !== children.length) {
    return null
  }
  const found = nodes.flatMap((node) => (node.type === 'element' ? [documentBlock(node)] : []))
  const keys = before && keepBlockKeys(before, found, newKey)
  const insideBefore = new Map(before?.map(({ key, inside }) => [key, inside]))
  const blocks: KeptBlock[] = []
  const kept: React.ReactNode[] = []
  let texts = 0
  for (const [index, node] of nodes.entries()) {
    const child = children[index]
    if (node.type === 'text') {
      // A text without a key goes by its place, and pushes on the blocks that are pushed past it.
      texts += 1
      kept.push(<Fragment key={`${blocks.at(-1)?.key ?? ''}:${texts}`}>{child}</Fragment>)
      continue
    }
    if (!isValidElement<WithChildren>(child)) {
      return null
    }
    texts = 0
    const key = keys?.[blocks.length] ?? child.key ?? String(index)
    const were = insideBefore.get(key) ?? null
    const inside =
      node.tagName !== 'pre' && (were || node.children.some(isLive))
        ? withKeptKeys(node, child.props.children, were, newKey)
        : null
    blocks.push({ ...found[blocks.length], key, inside: inside?.blocks ?? null })
    kept.push(cloneElement(child, inside ? { key, children: inside.children } : { key }))
  }
  return { children: Array.isArray(drawn) ? kept : kept[0], blocks }
}

type Kept = { element: React.ReactNode; blocks: KeptBlock[] | null; made: number }

function keep({ element, tree }: Drawing, before: Kept | null): Kept {
  let made = before?.made ?? 0
  const kept =
    isValidElement<WithChildren>(element) && (before?.blocks || isLive(tree))
      ? withKeptKeys(tree, element.props.children, before?.blocks ?? null, () => `+${(made += 1)}`)
      : null
  return isValidElement<WithChildren>(element) && kept
    ? { element: cloneElement(element, { children: kept.children }), blocks: kept.blocks, made }
    : { element, blocks: null, made }
}

/** Draws `input` again when it changes, in which each block goes on that is still there. */
function useKept<Input extends object>(
  input: Input,
  draw: (input: Input) => Drawing
): React.ReactNode {
  const [last, setLast] = useState(() => ({ input, ...keep(draw(input), null) }))
  if (shallow(last.input, input)) {
    return last.element
  }
  const next = { input, ...keep(draw(input), last) }
  setLast(next)
  return next.element
}

function drawMarkdown(options: Options): Drawing {
  const drawing: { tree: Root } = { tree: { type: 'root', children: [] } }
  const takeTree = () => (tree: Root) => {
    drawing.tree = tree
  }
  const element = Markdown({
    ...options,
    rehypePlugins: [...(options.rehypePlugins ?? []), takeTree]
  })
  return { element, tree: drawing.tree }
}

/**
 * `Markdown` for a document that is edited while it is read: a page that runs in it goes on, and a
 * board stays where the reader moved it, whatever is written around them.
 */
export function KeptMarkdown(options: Options): React.ReactNode {
  return useKept(options, drawMarkdown)
}

const drawTree = ({ tree, components }: { tree: Root; components: Components }): Drawing => ({
  element: renderMarkdownPreviewTree(tree, components),
  tree
})

/** The same for a part of a document that is drawn part by part. */
export function KeptTree(part: { tree: Root; components: Components }): React.ReactNode {
  return useKept(part, drawTree)
}
