import type { Element, ElementContent, Root, RootContent } from 'hast'
import {
  countMarkdownPreviewNodes,
  getMarkdownPreviewTreeText,
  isMarkdownPreviewBlockTooLarge
} from '@/components/editor/markdown-preview/render-tree/markdown-preview-tree-content'
import { LAYOUT_CLASSES } from '../../../shared/markdown-embed-blocks/layout-look'
import { hasWebPage } from './preview-pages'

const PIECE_NODES = 1024
const PIECE_CHARACTERS = 8192

const hasClass = ({ properties: { className } }: Element, name: string): boolean =>
  Array.isArray(className) && className.includes(name)

/**
 * The children of a callout, in groups that are each short enough to be drawn at once. One with a web
 * page in it is a group by itself: it stays the same, and running, whatever is written around it.
 */
function groupsOf(children: readonly ElementContent[]): ElementContent[][] {
  const groups: ElementContent[][] = [[]]
  let [nodes, characters, isPage] = [0, 0, false]
  for (const child of children) {
    const length = getMarkdownPreviewTreeText(child).length
    const size = countMarkdownPreviewNodes({ children: [child] }, PIECE_NODES)
    const wasPage = isPage
    isPage = hasWebPage(child)
    nodes += size
    characters += length
    if (isPage || wasPage || nodes > PIECE_NODES || characters > PIECE_CHARACTERS) {
      groups.push([])
      nodes = size
      characters = length
    }
    groups.at(-1)?.push(child)
  }
  return groups.filter((group) => group.length > 0)
}

function shortBlocksOf(node: RootContent): RootContent[] {
  if (
    node.type !== 'element' ||
    !LAYOUT_CLASSES.some((name) => hasClass(node, name)) ||
    !isMarkdownPreviewBlockTooLarge(node)
  ) {
    return [node]
  }
  if (!hasClass(node, 'orca-callout')) {
    return node.children.flatMap(shortBlocksOf)
  }
  const groups = groupsOf(node.children)
  return groups.flatMap((children, index): RootContent[] => {
    // What is too long by itself is only drawn where nothing is around it.
    if (children.length === 1 && isMarkdownPreviewBlockTooLarge(children[0])) {
      return shortBlocksOf(children[0])
    }
    const start = index === 0 ? node.position?.start : children[0].position?.start
    const end = children.at(-1)?.position?.end
    return [
      {
        ...node,
        properties: {
          ...node.properties,
          dataWentOn: index > 0,
          dataGoesOn: index < groups.length - 1
        },
        position: start && end && { start, end },
        children
      }
    ]
  })
}

/**
 * The preview draws a document block by block, and none that is too long. A long callout becomes
 * several that look like one, and long columns follow each other.
 */
export function splitLongLayoutBlocks(): (tree: Root) => void {
  return (tree) => {
    tree.children = tree.children.flatMap(shortBlocksOf)
  }
}
