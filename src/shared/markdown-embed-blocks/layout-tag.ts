import { decodeHtmlEntities } from '../text/html-entities'
import { readStartTagAttributes } from '../text/html-start-tag-attributes'

/** Feishu's Markdown lays a document out with these tags. What is between two of them is Markdown. */
export type LayoutTag = {
  name: 'callout' | 'grid' | 'column'
  closes: boolean
  attributes: ReadonlyMap<string, string>
  /** Where the tag is in the text it was read from. */
  start: number
  end: number
}

/** The attributes of a tag, for a pattern that reads the tag. */
export const TAG_ATTRIBUTES = `(?:\\s+[^\\s"'<>/=]+(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?)*`
const TAG = `<(/?)(callout|grid|column)(${TAG_ATTRIBUTES})\\s*>`
export const HTML_COMMENT = '<!--(?:(?!-->)[^])*(?:-->|$)'
const MENTION = /<\/?(?:callout|grid|column)[\s>]/i
/** Tags and nothing else up to the end of the line. */
const LINE = new RegExp(`(?:${TAG.replace('(callout', '(?:callout')}[ \\t]*)+(?=[\\r\\n]|$)`, 'iy')

export const mentionsLayoutTag = (source: string): boolean => MENTION.test(source)

/** Whether `text` is the start of a layout tag, as far as a reply has arrived. */
export function isUnfinishedLayoutTag(text: string): boolean {
  const [, name, attributes] = /^\s*<\/?([a-z]*)(\s[^<>]*)?$/i.exec(text) ?? []
  return (
    name !== undefined &&
    ['callout', 'grid', 'column'].some((whole) =>
      attributes === undefined ? whole.startsWith(name.toLowerCase()) : whole === name.toLowerCase()
    )
  )
}

/** Where a line of nothing but layout tags ends, or null when that is not what starts at `index`. */
export function layoutTagLineEnd(source: string, index: number): number | null {
  LINE.lastIndex = index
  return LINE.test(source) ? LINE.lastIndex : null
}

export const withoutLayoutTags = (html: string): string => html.replace(new RegExp(TAG, 'gi'), '')

/** The tags in a piece of HTML, but not those in its comments. */
export function readLayoutTags(html: string): LayoutTag[] {
  const tags: LayoutTag[] = []
  for (const found of html.matchAll(new RegExp(`${HTML_COMMENT}|${TAG}`, 'gi'))) {
    const name = found[2]?.toLowerCase()
    if (name) {
      tags.push({
        name: name === 'callout' || name === 'grid' ? name : 'column',
        closes: found[1] === '/',
        attributes: new Map(
          Array.from(readStartTagAttributes(found[3]), ([key, value]) => [
            key,
            decodeHtmlEntities(value)
          ])
        ),
        start: found.index,
        end: found.index + found[0].length
      })
    }
  }
  return tags
}

/** A part of a document in the order it is written: one tag, or anything else. */
export type LayoutPart = {
  tag: LayoutTag | null
  /** The tag may still be waiting for its end, and has everything after it until then. */
  isOpenEnded?: boolean
}

/** The nearest opening tag of `name` that is still open. */
function findOpen(parts: readonly LayoutPart[], open: readonly number[], name: string): number {
  return open.findLastIndex((index) => parts[index].tag?.name === name)
}

/**
 * Which tag closes which, by their places among `parts`; the end of `parts` closes one that is open
 * ended. A tag that belongs to no other is not among them, nor is a grid with anything but columns
 * in it, nor a column outside a grid: those are shown as if they were not there.
 */
export function pairLayoutTags(parts: readonly LayoutPart[]): Map<number, number> {
  const pairs = new Map<number, number>()
  const open: number[] = []
  parts.forEach(({ tag }, index) => {
    if (tag?.closes) {
      const found = findOpen(parts, open, tag.name)
      if (found >= 0) {
        pairs.set(open[found], index)
        open.length = found
      }
    } else if (tag) {
      open.push(index)
    }
  })
  for (const index of open) {
    if (parts[index].isOpenEnded) {
      pairs.set(index, parts.length)
    }
  }
  const columns = new Set<number>()
  for (const [grid, end] of pairs) {
    if (parts[grid].tag?.name !== 'grid') {
      continue
    }
    const inside: number[] = []
    let next = grid + 1
    for (let close = pairs.get(next); close !== undefined; close = pairs.get(next)) {
      if (parts[next].tag?.name !== 'column') {
        break
      }
      inside.push(next)
      next = close + 1
    }
    if (next >= end && (inside.length > 0 || end === parts.length)) {
      inside.forEach((column) => columns.add(column))
    } else {
      pairs.delete(grid)
    }
  }
  for (const index of pairs.keys()) {
    if (parts[index].tag?.name === 'column' && !columns.has(index)) {
      pairs.delete(index)
    }
  }
  return pairs
}
