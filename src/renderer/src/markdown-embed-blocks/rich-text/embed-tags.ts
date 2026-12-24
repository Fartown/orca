import { normalizeMarkdownReferenceLinks } from '@/components/editor/markdown/source-scanning/markdown-reference-link-normalization'
import {
  matchMarkdownEmbedTag,
  rewriteAroundMarkdownEmbedTags
} from '../../../../shared/markdown-embed-blocks/embed-tag'
import {
  layoutTagLineEnd,
  readLayoutTags
} from '../../../../shared/markdown-embed-blocks/layout-tag'

const REST_OF_LINE = /[ \t]*(?:\r?\n|$)/y
const LIST_MARKER = /^[ \t]*(?:[*+-]|\d{1,9}[.)])[ \t]+/

/** Leaves the tags alone: a line of a page's script can look like a link definition. */
export const normalizeOuterLinks = (source: string): string =>
  rewriteAroundMarkdownEmbedTags(source, normalizeMarkdownReferenceLinks)

const unquoted = (line: string): string => line.replace(/^(?: {0,3}> ?)+/, '')

/** Whether a line indented by `indent` goes on with a list item above it. */
function continuesListItem(source: string, lineStart: number, indent: number): boolean {
  for (let end = lineStart - 1; end > 0;) {
    const start = source.lastIndexOf('\n', end - 1) + 1
    const line = unquoted(source.slice(start, end))
    const text = line.search(/\S/)
    if (text !== -1 && text < indent) {
      return (LIST_MARKER.exec(line)?.[0].length ?? Infinity) <= indent
    }
    end = start - 1
  }
  return false
}

/** The lines of a block without what the quote or list around it puts in front of each. */
const withoutPrefix = (text: string, prefix: string): string =>
  text
    .split('\n')
    .map((line) =>
      line.startsWith(prefix) ? line.slice(prefix.length) : line === prefix.trimEnd() ? '' : line
    )
    .join('\n')

/** Where the tag of a callout or a column ends that has a line of a list item for itself. */
function listedLayoutTagEnd(source: string, index: number): number | undefined {
  const lineEnd = layoutTagLineEnd(source, index)
  const lineStart = source.lastIndexOf('\n', index - 1) + 1
  const indent = unquoted(source.slice(lineStart, index))
  return lineEnd !== null &&
    indent &&
    !indent.trim() &&
    continuesListItem(source, lineStart, indent.length)
    ? index + readLayoutTags(source.slice(index, lineEnd))[0].end
    : undefined
}

/** The tag that starts at `index`: a block when its lines hold nothing else, or part of a text. */
export function matchEmbedTag(
  source: string,
  index: number
): { kind: 'block-html' | 'inline-html'; end: number; text: string } | null {
  if (source[index] !== '<') {
    return null
  }
  const end = matchMarkdownEmbedTag(source, index)?.end ?? listedLayoutTagEnd(source, index)
  const lineStart = source.lastIndexOf('\n', index - 1) + 1
  const prefix = source.slice(lineStart, index)
  if (end === undefined || (/\\*$/.exec(prefix)?.[0].length ?? 0) % 2 === 1) {
    return null
  }
  const text = source.slice(index, end)
  const indent = unquoted(prefix)
  REST_OF_LINE.lastIndex = end
  const isBlock =
    REST_OF_LINE.test(source) &&
    !indent.trim() &&
    (!indent || continuesListItem(source, lineStart, indent.length))
  return isBlock
    ? { kind: 'block-html', end, text: prefix ? withoutPrefix(text, prefix) : text }
    : { kind: 'inline-html', end, text }
}
