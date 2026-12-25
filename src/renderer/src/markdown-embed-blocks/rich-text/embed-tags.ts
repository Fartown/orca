import { normalizeMarkdownReferenceLinks } from '@/components/editor/markdown/source-scanning/markdown-reference-link-normalization'
import {
  matchMarkdownEmbedTag,
  rewriteAroundMarkdownEmbedTags
} from '../../../../shared/markdown-embed-blocks/embed-tag'
import {
  HTML_COMMENT,
  layoutTagLineEnd,
  readLayoutTags,
  TAG_ATTRIBUTES
} from '../../../../shared/markdown-embed-blocks/layout-tag'

type EmbedTagMatch = { kind: 'block-html' | 'inline-html'; end: number; text: string }

const REST_OF_LINE = /[ \t]*(?:\r?\n|$)/y
const LIST_MARKER = /^[ \t]*(?:[*+-]|\d{1,9}[.)])[ \t]+/

/** Leaves the tags alone: a line of a page's script can look like a link definition. */
export const normalizeOuterLinks = (source: string): string =>
  rewriteAroundMarkdownEmbedTags(source, normalizeMarkdownReferenceLinks)

const unquoted = (line: string): string => line.replace(/^(?: {0,3}> ?)+/, '')

/** Four spaces more than what is around a line make it code, or a part of the text above it. */
const TOO_FAR = 4

/** How much further in a line indented by `indent` is than the list item it starts a block of. */
export function depthInItem(source: string, lineStart: number, indent: number): number | null {
  let within = indent
  for (let end = lineStart - 1; end > 0 && within > 0;) {
    const start = source.lastIndexOf('\n', end - 1) + 1
    const line = unquoted(source.slice(start, end))
    const text = line.search(/\S/)
    if (text !== -1 && text < within) {
      const depth = indent - (LIST_MARKER.exec(line)?.[0].length ?? Infinity)
      if (depth >= 0) {
        return depth < TOO_FAR ? depth : null
      }
      within = text
    }
    end = start - 1
  }
  return null
}

/** The lines of a block without what the quote or list around it puts in front of each. */
const withoutPrefix = (text: string, prefix: string): string =>
  text
    .split('\n')
    .map((line) =>
      line.startsWith(prefix) ? line.slice(prefix.length) : line === prefix.trimEnd() ? '' : line
    )
    .join('\n')

/** Where the tag of a callout or a column ends that has an indented line for itself. */
function indentedLayoutTagEnd(source: string, index: number): number | undefined {
  const lineEnd = layoutTagLineEnd(source, index)
  const lineStart = source.lastIndexOf('\n', index - 1) + 1
  const indent = unquoted(source.slice(lineStart, index))
  return lineEnd !== null &&
    indent &&
    !indent.trim() &&
    (indent.length >= TOO_FAR || depthInItem(source, lineStart, indent.length) !== null)
    ? index + readLayoutTags(source.slice(index, lineEnd))[0].end
    : undefined
}

const TABLE_PART = new RegExp(`${HTML_COMMENT}|<(/?)table${TAG_ATTRIBUTES}\\s*>`, 'gi')
const EMPTY_LINE = /\n[ \t>]*\r?(?:\n|$)/g

/** Where the table written as HTML ends that starts at `index`. An empty line would end the HTML first. */
function htmlTableEnd(source: string, index: number): number | undefined {
  if (!/<table[\s>]/iy.test(source.slice(index, index + 7))) {
    return undefined
  }
  EMPTY_LINE.lastIndex = index
  const html = source.slice(index, EMPTY_LINE.exec(source)?.index)
  let open = 0
  for (const { 0: part, 1: closes, index: at } of html.matchAll(TABLE_PART)) {
    open += closes === undefined ? 0 : closes ? -1 : 1
    if (open === 0 && closes) {
      return index + at + part.length
    }
  }
  return undefined
}

const EMPTY = /^[ \t>]*\r?$/
/** An empty line, or one with the tags of a callout or a column. */
const APART = /^[ \t>]*(?:<\/?(?:callout|grid|column)(?=[\s>])[^\n]*)?\r?$/i
const MARKERS = /^(?:[ \t]*(?:[*+-]|\d{1,9}[.)])[ \t]+)*/

/**
 * The table or the image written as HTML that has the line starting with `prefix`. It is a block
 * where that is saved as it was written, and else the only thing, or the first, in a paragraph.
 */
function matchDrawnHtml(source: string, index: number, prefix: string): EmbedTagMatch | null {
  const tableEnd = htmlTableEnd(source, index)
  const image = tableEnd ? undefined : /^<img\b[^>]*>/i.exec(source.slice(index, index + 4096))
  const end = tableEnd ?? (image ? index + image[0].length : undefined)
  const indent = unquoted(prefix)
  if (end === undefined || indent.replace(MARKERS, '').trim()) {
    return null
  }
  const lineStart = index - prefix.length
  const lineEnd = source.indexOf('\n', end)
  const before = source.slice(
    source.lastIndexOf('\n', lineStart - 2) + 1,
    Math.max(lineStart - 1, 0)
  )
  const [after] = lineEnd === -1 ? [''] : source.slice(lineEnd + 1).split('\n', 1)
  const isListed = !indent.trim() && depthInItem(source, lineStart, indent.length) !== null
  const isAlone = !source.slice(end, lineEnd === -1 ? undefined : lineEnd).trim()
  const isBlock =
    isAlone && (isListed ? !EMPTY.test(before) : !indent && APART.test(before) && APART.test(after))
  if (image && !(isListed && isBlock)) {
    return null
  }
  const around = isListed ? prefix : prefix.slice(0, prefix.length - indent.length)
  return {
    kind: isBlock ? 'block-html' : 'inline-html',
    end,
    text: withoutPrefix(source.slice(index, end), around)
  }
}

const READ_HERE = /<\/?(?:html5-block|whiteboard|callout|grid|column|table|img)[\s/>]/iy

/** The tag that starts at `index`: a block when its lines hold nothing else, or part of a text. */
export function matchEmbedTag(source: string, index: number): EmbedTagMatch | null {
  READ_HERE.lastIndex = index
  if (!READ_HERE.test(source)) {
    return null
  }
  const lineStart = source.lastIndexOf('\n', index - 1) + 1
  const prefix = source.slice(lineStart, index)
  const end = matchMarkdownEmbedTag(source, index)?.end ?? indentedLayoutTagEnd(source, index)
  if (end === undefined) {
    return matchDrawnHtml(source, index, prefix)
  }
  if ((/\\*$/.exec(prefix)?.[0].length ?? 0) % 2 === 1) {
    return null
  }
  const text = source.slice(index, end)
  const indent = unquoted(prefix)
  REST_OF_LINE.lastIndex = end
  const isAlone = REST_OF_LINE.test(source) && !indent.trim()
  const depth = indent ? depthInItem(source, lineStart, indent.length) : 0
  if (!isAlone || depth === null) {
    return { kind: 'inline-html', end, text }
  }
  // What the tag is indented by for itself is a part of the page.
  const around = prefix.slice(0, prefix.length - depth)
  return { kind: 'block-html', end, text: withoutPrefix(text, around) }
}
