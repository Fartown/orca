import type { Code, Nodes, Root } from 'mdast'
import { cloneElement, isValidElement, useMemo, useState, type ReactNode } from 'react'
import {
  keepBlockKeys,
  type DocumentBlock,
  type KeyedBlock
} from '../../../src/shared/markdown-embed-blocks/block-keys'
import { plainText } from '../components/markdown/parsing/mobile-markdown-plain-text'
import { isDrawnFence } from './drawn-fence'

/** A block, and the ones in it when there is something among them that the reader uses. */
type KeptBlock = KeyedBlock & { inside: KeptBlock[] | null }
type Kept = { root: Root | null; blocks: KeptBlock[] | null; made: number }

const NOTHING: Kept = { root: null, blocks: null, made: 0 }
/** Starts the key of a block that came later; the ones a document opened with go by their place. */
const LATER = '+'
const keys = new WeakMap<Nodes, string>()

/** The key of a block among those beside it; none where nothing runs, and its place will do. */
export const keyOf = (node: Nodes): string | undefined => keys.get(node)

/** What was drawn of the block at `place`, under the key it keeps. */
export function withKeptKey(node: Nodes, place: number, drawn: ReactNode): ReactNode {
  const key = keyOf(node)
  if (key === undefined || !isValidElement(drawn)) {
    return drawn
  }
  // A picture goes by its address: another one in its place is not to pass for it.
  const own = node.type === 'code' || drawn.key === String(place) ? null : drawn.key
  return cloneElement(drawn, {
    key: own === null ? key : key.startsWith(LATER) ? `${key} ${own}` : own
  })
}

/** What runs in a node of a document, or can be moved about and zoomed. */
function liveIn(node: Nodes): Code[] {
  if (node.type === 'code') {
    return isDrawnFence(node) ? [node] : []
  }
  return 'children' in node ? node.children.flatMap((child: Nodes) => liveIn(child)) : []
}

/** The key of a row of a table: that of the cell in it where something runs, if there is one. */
export function keyOfRow(cells: readonly Nodes[]): string | undefined {
  const [first] = cells
  return first && keyOf(first) !== undefined
    ? keyOf(cells.find((cell) => liveIn(cell).length > 0) ?? first)
    : undefined
}

function documentBlock(node: Nodes): DocumentBlock {
  const live = liveIn(node)
  const isLive = live.length > 0
  return {
    kind: [
      node.type,
      node.type === 'code' ? node.lang : '',
      node.type === 'blockquote' ? node.data?.layout?.name : '',
      isLive
    ].join(' '),
    text: plainText(node),
    isLive,
    live: isLive ? live.map(({ value }) => value).join('\n') : undefined
  }
}

/** Gives blocks that are beside each other the keys the same ones had `before`. */
function keepKeys(
  nodes: readonly Nodes[],
  before: readonly KeptBlock[] | null,
  newKey: () => string
): KeptBlock[] {
  const blocks = nodes.map(documentBlock)
  const kept = before
    ? keepBlockKeys(before, blocks, newKey)
    : blocks.map((_, place) => String(place))
  const insideBefore = new Map(before?.map(({ key, inside }) => [key, inside]))
  return nodes.map((node, place) => {
    const key = kept[place]
    const were = insideBefore.get(key) ?? null
    keys.set(node, key)
    return {
      ...blocks[place],
      key,
      inside:
        'children' in node && (were || blocks[place].isLive)
          ? keepKeys(node.children, were, newKey)
          : null
    }
  })
}

function keep(root: Root, before: Kept): Kept {
  let { made } = before
  const blocks = keepKeys(root.children, before.blocks, () => `${LATER}${(made += 1)}`)
  return { root, blocks, made }
}

/**
 * For a document that is changed while it is read: in the next `root` each block goes on that is
 * still there, whatever is written around it, so that a page in it does not start over.
 */
export function useKeptBlocks(root: Root, isDocument: boolean): void {
  const hasLive = useMemo(() => isDocument && liveIn(root).length > 0, [isDocument, root])
  const [last, setLast] = useState(() => (hasLive ? keep(root, NOTHING) : NOTHING))
  if (last.root !== root && (hasLive || last.blocks)) {
    setLast(keep(root, last))
  }
}
