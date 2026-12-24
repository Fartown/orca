import type { Nodes, Parent, RootContent } from 'mdast'
import { holdsBlocks } from '../../../src/shared/markdown-embed-blocks/layout-tree'
import { attrValue } from '../components/markdown/parsing/mobile-markdown-preview-html'

export type TextSide = 'left' | 'center' | 'right'
/** An HTML tag with blocks in it, and the side those are on; null where nothing says so. */
export type OpenTag = { name: string; side: TextSide | null }

const TAG =
  /<!--(?:(?!-->)[\s\S])*(?:-->|$)|<(\/?)(a|center|div|p|h[1-6])(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi
const ALIGNED = /<center[\s>]|<(?:div|p|h[1-6])\s(?:[^<>]*\s)?align\s*=/i

export const mentionsSide = (html: string): boolean => ALIGNED.test(html)

/** The side an element puts its blocks on, by its name and its `align`. */
export function sideOf(name: string, written: string): TextSide | null {
  const align = name === 'center' ? name : written.toLowerCase()
  return align === 'left' || align === 'center' || align === 'right' ? align : null
}

/** A paragraph of HTML ends where the next block starts. */
function endParagraph(open: OpenTag[]): void {
  if (open.at(-1)?.name === 'p') {
    open.pop()
  }
}

/** Keeps `open` up to date with the tags in `html`, and tells where the side changes. */
export function followSides(
  html: string,
  open: OpenTag[],
  onChange?: (at: number, side: TextSide | null) => void
): void {
  let links = 0
  for (const { 0: tag, 1: slash, 2: written, index } of html.matchAll(TAG)) {
    const name = written?.toLowerCase()
    if (!name) {
      continue
    }
    if (name === 'a') {
      links = Math.max(0, links + (slash ? -1 : 1))
      continue
    }
    const before = open.at(-1)?.side ?? null
    const opened = open.findLastIndex((other) => other.name === name)
    if (!slash) {
      endParagraph(open)
      open.push({ name, side: sideOf(name, attrValue(tag, 'align')) ?? open.at(-1)?.side ?? null })
    } else if (opened !== -1) {
      open.length = opened
    }
    const side = open.at(-1)?.side ?? null
    // Cut in two, a link around the block would be none.
    if (side !== before && links === 0) {
      onChange?.(slash ? index + tag.length : index, side)
    }
  }
}

/** Puts the blocks on each side into a quote, which holds them until their HTML is Markdown. */
export function groupBySide(parent: Parent): void {
  for (const child of parent.children) {
    if (holdsBlocks(child)) {
      groupBySide(child)
    }
  }
  if (!parent.children.some((child) => child.type === 'html' && mentionsSide(child.value))) {
    return
  }
  const result: RootContent[] = []
  const open: OpenTag[] = []
  const put = (node: RootContent, side: TextSide | null): void => {
    const last = result.at(-1)
    const group = last?.type === 'blockquote' ? last.data?.layout : undefined
    if (!side) {
      result.push(node)
    } else if (last && 'children' in last && group?.name === 'side' && group.side === side) {
      const inside: Parent = last
      inside.children.push(node)
    } else {
      const quote: Parent & RootContent = {
        type: 'blockquote',
        children: [],
        data: { layout: { name: 'side', side } }
      }
      quote.children.push(node)
      result.push(quote)
    }
  }
  for (const child of parent.children) {
    if (child.type !== 'html') {
      endParagraph(open)
      put(child, open.at(-1)?.side ?? null)
      continue
    }
    let side = open.at(-1)?.side ?? null
    let from = 0
    const putTo = (end: number): void => {
      const value = child.value.slice(from, end)
      from = end
      if (value.trim()) {
        put({ type: 'html', value }, side)
      }
    }
    followSides(child.value, open, (at, next) => {
      putTo(at)
      side = next
    })
    putTo(child.value.length)
  }
  parent.children = result
}

/** Pictures in a row are where the first of them says the row is. */
function centerImages(node: Nodes): void {
  if (node.type === 'image') {
    node.data = { ...node.data, centered: true }
  } else if ('children' in node) {
    node.children.forEach(centerImages)
  }
}

/** Puts the blocks of those quotes back where the quotes are, each with its side. */
export function placeBySide<T extends Parent>(parent: T): T {
  parent.children = parent.children.flatMap((child): RootContent[] => {
    if (holdsBlocks(child)) {
      placeBySide(child)
    }
    const group = child.type === 'blockquote' ? child.data?.layout : undefined
    if (child.type !== 'blockquote' || group?.name !== 'side') {
      return [child]
    }
    return child.children.map((block) => {
      const side = block.data?.side ?? group.side
      block.data = { ...block.data, side }
      if (side === 'center' && (block.type === 'paragraph' || block.type === 'heading')) {
        centerImages(block)
      }
      return block
    })
  })
  return parent
}
