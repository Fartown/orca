import type { Parent, RootContent } from 'mdast'
import {
  pairLayoutTags,
  readLayoutTags,
  type LayoutPart
} from '../../../src/shared/markdown-embed-blocks/layout-tag'
import { holdsBlocks } from '../../../src/shared/markdown-embed-blocks/layout-tree'
import { keptBlock, readHtmlBlocks } from './html-blocks'

const TABLE_TAG =
  /<!--(?:(?!-->)[\s\S])*(?:-->|$)|<(\/?)(table|caption|col|colgroup|thead|tbody|tfoot|tr|td|th)(?=[\s/>]|$)(?:[^<>"']|"[^"]*"|'[^']*')*>?/gi
const TABLE = /<table(?=[\s/>]|$)/i
/** A cell that starts where its HTML ends has Markdown in it. */
const OPEN_CELL = /<t[dh](?:\s[^<>]*)?>\s*$/i
const UNFINISHED_TAG = /<(?:[a-z/][^<>]*)?$/i

export const mentionsTable = (source: string): boolean => TABLE.test(source)

/** Of each table that is not closed yet, whether a cell is; and how many tags the outermost has had. */
export type OpenTables = { cells: boolean[]; tags: number }
/** Where the tables that started end, or that the one before was never closed. */
type TablesEnd = { at: number; isClosed: boolean }

export const noTables = (): OpenTables => ({ cells: [], tags: 0 })

/** Keeps `open` up to date with the tables in `html`, up to where the outermost one ends. */
export function followTables(html: string, open: OpenTables, from = 0): TablesEnd | null {
  const { cells } = open
  const tags = new RegExp(TABLE_TAG)
  tags.lastIndex = from
  for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
    const [, slash, written] = tag
    const name = written?.toLowerCase()
    if (name === 'table' && slash) {
      cells.pop()
      if (cells.length === 0) {
        return { at: tags.lastIndex, isClosed: true }
      }
    } else if (name === 'table') {
      // Only a cell can have another table in it.
      if (cells.at(-1) === false) {
        return { at: tag.index, isClosed: false }
      }
      cells.push(false)
    } else if (name && cells.length > 0) {
      cells[cells.length - 1] = !slash && (name === 'td' || name === 'th')
      open.tags += cells.length === 1 ? 1 : 0
    }
  }
  return null
}

/** The place after a table: which of the blocks it is in, and where in the HTML of that. */
type Place = TablesEnd & { index: number }

/** Where a table ends that starts at `at` in the HTML of the block at `first`. */
function endOfTable(
  blocks: readonly RootContent[],
  first: number,
  at: number,
  takesRest: boolean
): Place {
  const open = noTables()
  let last: Place = { index: first, at, isClosed: false }
  for (let index = first; index < blocks.length; index += 1) {
    const html = textOf(blocks[index])
    const tagsBefore = open.tags
    const end = html ? followTables(html, open, index === first ? at : 0) : null
    if (end) {
      return end.isClosed || index === first ? { index, ...end } : last
    }
    if (index === first || open.tags > tagsBefore) {
      last = { index, at: html.length, isClosed: false }
    }
  }
  const isInCell = open.cells.at(-1) === true && OPEN_CELL.test(textOf(blocks[last.index]))
  return takesRest && isInCell
    ? { index: blocks.length - 1, at: Number.POSITIVE_INFINITY, isClosed: false }
    : last
}

const textOf = (block: RootContent | undefined): string =>
  block?.type === 'html' ? block.value : ''

/** The HTML without the layout tags that belong to no other: they are as if they were not there. */
function withoutLoneTags(html: string, isArriving: boolean): string {
  const tags = readLayoutTags(html)
  const parts = tags.flatMap((tag, index): LayoutPart[] => {
    const isFollowed = html.slice(tag.end, tags[index + 1]?.start).trim() !== ''
    return [{ tag, isOpenEnded: isArriving }, ...(isFollowed ? [{ tag: null }] : [])]
  })
  const paired = new Set([...pairLayoutTags(parts)].flat())
  const lone = parts.flatMap(({ tag }, index) => (tag && !paired.has(index) ? [tag] : []))
  return [{ end: 0 }, ...lone].map(({ end }, index) => html.slice(end, lone[index]?.start)).join('')
}

const isTable = (block: RootContent): boolean =>
  block.type === 'blockquote' && block.data?.layout?.name === 'table'

/**
 * Reads the HTML tables among the blocks of a document, with the Markdown that is in them. One
 * that is never closed ends with the last of its rows. With `takesRest`, it is still being written.
 */
export function layOutTables(parent: Parent, takesRest: boolean): void {
  // Outside a page there is nothing to read HTML with.
  if (typeof DOMParser === 'undefined') {
    return
  }
  const result: RootContent[] = []
  const put = (value: string): void => {
    if (value.trim()) {
      result.push({ type: 'html', value })
    }
  }
  const blocks: RootContent[] = [...parent.children]
  blocks.forEach((block) => holdsBlocks(block) && layOutTables(block, takesRest))
  for (let first = 0; first < blocks.length; first += 1) {
    const written = textOf(blocks[first])
    const start = startOfTable(written)
    if (start === -1) {
      result.push(blocks[first]!)
      continue
    }
    const end = endOfTable(blocks, first, start, takesRest)
    const kept: RootContent[] = []
    let html = ''
    for (let index = first; index <= end.index; index += 1) {
      const block = blocks[index]!
      html +=
        block.type === 'html'
          ? block.value.slice(index === first ? start : 0, index === end.index ? end.at : undefined)
          : keptBlock(kept.push(block) - 1)
    }
    const isArriving = takesRest && !end.isClosed
    const arrived = isArriving ? html.replace(UNFINISHED_TAG, '') : html
    const read = readHtmlBlocks(withoutLoneTags(arrived, isArriving), kept)
    const rest = textOf(blocks[end.index]).slice(end.at)
    if (isArriving || read.some(isTable)) {
      put(written.slice(0, start))
      result.push(...read)
    } else {
      put(written.slice(0, first === end.index ? end.at : undefined))
      result.push(...blocks.slice(first + 1, end.index))
      put(first === end.index ? '' : textOf(blocks[end.index]).slice(0, end.at))
    }
    first = end.index
    if (rest.trim()) {
      blocks[first] = { type: 'html', value: rest }
      first -= 1
    }
  }
  parent.children = result
}

/** Where the first table starts that is not in a comment. */
function startOfTable(html: string): number {
  if (!TABLE.test(html)) {
    return -1
  }
  for (const tag of html.matchAll(TABLE_TAG)) {
    if (tag[2]?.toLowerCase() === 'table' && !tag[1]) {
      return tag.index
    }
  }
  return -1
}
