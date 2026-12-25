import type { MarkdownLexerConfiguration, MarkdownToken, MarkdownTokenizer } from '@tiptap/core'
import { registerMarkdownLookbehindTokenizerStart } from '@/components/editor/markdown/source-scanning/markdown-tokenizer-start'
import type { RichMarkdownSourceTransport } from '@/components/editor/rich-markdown/document/rich-markdown-source-transport'
import {
  pairLayoutTags,
  readLayoutTags,
  type LayoutPart
} from '../../../../shared/markdown-embed-blocks/layout-tag'
import { depthInItem } from './embed-tags'

/** Two tags as they were written, and the lines that only keep what is between them apart from them. */
export type WrittenLayout = { open: string; lead: string; tail: string; close: string }

/** A part of the source the editor reads, in which every tag is in an envelope. */
type SourcePart = LayoutPart & { written: string; start: number; end: number }
/** The tags among the blocks of one parent. Places are in the `length` characters they were read from. */
type Siblings = {
  length: number
  parts: readonly SourcePart[]
  pairs: ReadonlyMap<number, number>
  openedAt: ReadonlyMap<number, number>
}

const AFTER_NAME = '(?:%20|%0A|%09|%3E)'
const LAYOUT_TAG = `(?:%20){0,3}%3C(?:%2F)?(?:callout|grid|column)${AFTER_NAME}`
const LAYOUT_TAG_LINE = new RegExp(
  `^\\s*(?:\\[\\[[^\\]]*-html:${LAYOUT_TAG}[^\\]]*\\]\\]\\s*)+$`,
  'i'
)

const LAYOUT_OPENING = new RegExp(
  `^\\[\\[[^\\]]*-html:(?:%20){0,3}%3C(?:callout|grid)${AFTER_NAME}`,
  'i'
)

/** Whether there are only layout tags, each in an envelope, on a line of the source. */
export const isLayoutTagLine = (line: string): boolean => LAYOUT_TAG_LINE.test(line)

/** Whether a line of the source starts with the tag that opens a callout or columns. */
export const opensLayout = (line: string): boolean => LAYOUT_OPENING.test(line)

/**
 * The line breaks of the space before a tag, but not its indent, which is set by what is around the
 * block: a list above a tag that is indented by itself would take the tag in.
 */
const breaksOf = (space: string, most = Infinity): string =>
  '\n'.repeat(Math.min(most, space.split('\n').length - 1)) || space

function readInside(source: string): { lead: string; body: string; tail: string } {
  let [start, end] = [0, source.length]
  while (start < end && ' \t\n'.includes(source[start])) {
    start += 1
  }
  while (end > start && ' \t\n'.includes(source[end - 1])) {
    end -= 1
  }
  if (start === end) {
    const lines = source.split('\n').length - 1
    const lead = '\n'.repeat(Math.min(2, Math.ceil(lines / 2)))
    return { lead, body: '', tail: '\n'.repeat(Math.min(2, lines - lead.length)) }
  }
  const [before, after] = [source.slice(0, start), source.slice(end)]
  const lead = before.includes('\n') ? (/^(?:[ \t]*\n){0,2}/.exec(before)?.[0] ?? '') : before
  return { lead, body: source.slice(lead.length, end), tail: breaksOf(after, 2) }
}

/** Reads callouts and grids with what is in them, into tokens named like the nodes for them. */
export function layoutTagTokenizer(transport: RichMarkdownSourceTransport): MarkdownTokenizer {
  const html = `\\[\\[${transport.authoredPrefix.slice(2)}(?:inline|block)-html:`
  const opening = new RegExp(`^ {0,3}${html}(?:%20){0,3}%3C(?:callout|grid)${AFTER_NAME}`, 'i')
  const lineOpening = new RegExp(`(?<=\\n {0,3})${html}%3C(?:callout|grid)${AFTER_NAME}`, 'i')
  const envelopes = new RegExp(`${html}(${LAYOUT_TAG}[^\\]]*)\\]\\]`, 'gi')
  /** The start of a line that is in a list, a quote, a table or other HTML, as are the tags on it. */
  const otherLine = new RegExp(
    `[ \\t]*(?:>|\\||[-*+][ \\t]|\\d{1,9}[.)][ \\t]|${html}(?!${LAYOUT_TAG}))`,
    'iy'
  )
  // Marked reads the blocks of one parent into one array.
  const known = new WeakMap<MarkdownToken[], Siblings>()

  function readSiblings(source: string): Siblings {
    const parts: SourcePart[] = []
    let read = 0
    const readTo = (start: number, end: number): void => {
      if (/\S/.test(source.slice(read, start))) {
        parts.push({ tag: null, written: '', start: read, end: start })
      }
      read = end
    }
    let [searched, isOwnLine] = [0, true]
    for (const { index, 0: envelope, 1: value } of source.matchAll(envelopes)) {
      const line = source.slice(searched, index).lastIndexOf('\n') + 1
      if (line > 0 || searched === 0) {
        const lineStart = searched + line
        otherLine.lastIndex = lineStart
        const spaces = source.slice(lineStart, index).search(/[^ \t]|$/)
        isOwnLine =
          spaces < 4 && !otherLine.test(source) && depthInItem(source, lineStart, spaces) === null
      }
      searched = index + envelope.length
      const written = decodeURIComponent(value)
      const [tag] = readLayoutTags(written)
      if (isOwnLine && tag?.end === written.length) {
        readTo(index, searched)
        parts.push({ tag, written, start: index, end: searched })
      }
    }
    readTo(source.length, source.length)
    const pairs = pairLayoutTags(parts)
    const openedAt = new Map(Array.from(pairs.keys(), (index) => [parts[index].start, index]))
    return { length: source.length, parts, pairs, openedAt }
  }

  return {
    name: 'calloutBlock',
    level: 'block',
    start: registerMarkdownLookbehindTokenizerStart(
      `${transport.startFor('inline-html')}%3C`,
      (source) => source.search(lineOpening),
      4
    ),
    tokenize(source, tokens, lexer) {
      if (!opening.test(source)) {
        return undefined
      }
      const siblings = known.get(tokens) ?? readSiblings(source)
      known.set(tokens, siblings)
      const { parts, pairs, openedAt } = siblings
      const read = siblings.length - source.length
      const index = openedAt.get(read + source.search(/[^ ]/))
      const end = index === undefined ? undefined : pairs.get(index)
      if (index === undefined || end === undefined) {
        return undefined
      }
      const between = (one: number, other: number): string =>
        source.slice(parts[one].end - read, parts[other].start - read)
      const readBlock = (type: string, start: number, last: number, space = ''): MarkdownToken => {
        const { body, ...lines } = readInside(between(start, last))
        const written: WrittenLayout = {
          open: breaksOf(space) + parts[start].written.trimStart(),
          ...lines,
          close: parts[last].written.trimStart()
        }
        return { type, written, tokens: readBlocks(lexer, body) }
      }
      const raw = source.slice(0, parts[end].end - read)
      if (parts[index].tag?.name === 'callout') {
        return { ...readBlock('calloutBlock', index, end), raw }
      }
      const columns: MarkdownToken[] = []
      let last = index
      for (let next = pairs.get(last + 1); next !== undefined; next = pairs.get(last + 1)) {
        columns.push(readBlock('columnBlock', last + 1, next, between(last, last + 1)))
        last = next
      }
      const written: WrittenLayout = {
        open: parts[index].written.trimStart(),
        lead: '',
        tail: breaksOf(between(last, end)),
        close: parts[end].written.trimStart()
      }
      return { type: 'columnsBlock', raw, written, tokens: columns }
    }
  }
}

/** The blocks of a list item without space between them are `text` to Marked. */
const readBlocks = (lexer: MarkdownLexerConfiguration, body: string): MarkdownToken[] =>
  body
    ? lexer
        .blockTokens(body)
        .map((token) => (token.type === 'text' ? { ...token, type: 'paragraph' } : token))
    : []
