import type { MarkdownLexerConfiguration, MarkdownToken } from '@tiptap/core'
import { isLayoutTagLine, opensLayout } from './layout-tag-tokens'

const MARKER = /^[ \t]*\S+[ \t]{1,4}/
const LAYOUT_BLOCKS = new Set(['calloutBlock', 'columnsBlock'])

/** The lines of an item without what they are indented by for being in it. */
function linesOf(raw: string): string[] {
  const { length } = MARKER.exec(raw)?.[0] ?? ''
  return raw
    .split('\n')
    .map((line, index) =>
      line.slice(index === 0 ? length : Math.min(length, line.search(/[^ \t]|$/)))
    )
}

/** Whether a block of HTML starts with the line at `index`, or with the callout or the columns there. */
function isHtmlAt(lines: readonly string[], index: number, lexer: MarkdownLexerConfiguration) {
  const line = lines[index].trim()
  if (!line.startsWith('[[')) {
    return false
  }
  const source = opensLayout(line) ? lines.slice(index).join('\n').trim() : line
  const type = isLayoutTagLine(line) ? undefined : lexer.blockTokens(source)[0]?.type
  return type === undefined || type === 'rawMarkdownHtmlBlock' || LAYOUT_BLOCKS.has(type)
}

function readItem(item: MarkdownToken, lexer: MarkdownLexerConfiguration): MarkdownToken[] {
  const tokens = item.tokens ?? []
  const [first, last] = [tokens[0], tokens.at(-1)]
  // The numbered lists in an item were taken out of it, with what is below them.
  const nested = last?.type === 'list' && last.ordered ? [last.raw ?? ''] : []
  const lines = linesOf([item.raw ?? '', ...nested].join('\n'))
  const textLines = first?.type === 'paragraph' ? (first.raw ?? '').split('\n').length : 0
  // Right below the text, a line that is too far in goes on that text.
  const html = lines.findIndex(
    (line, index) =>
      index > 0 && !(index < textLines && /^ {4}/.test(line)) && isHtmlAt(lines, index, lexer)
  )
  if (html === -1) {
    return tokens
  }
  const below = Math.min(textLines, html)
  const text = lines.slice(0, below).join('\n').trim()
  return [
    ...(text ? [{ type: 'paragraph', raw: text, tokens: lexer.inlineTokens(text) }] : []),
    ...lexer.blockTokens(
      lines
        .slice(below)
        .join('\n')
        .replace(/^(?:[ \t]*\n)+|\s+$/g, '')
    )
  ]
}

/**
 * The parser of numbered lists knows a few blocks that end the text above them, but not raw HTML, and
 * would leave that in the text as the code it travels as. It also takes one space too few off the
 * lines of an item, and has a list in a callout take the end of the callout in.
 */
export function splitHtmlFromItems(
  list: MarkdownToken,
  lexer: MarkdownLexerConfiguration
): MarkdownToken {
  return {
    ...list,
    items: list.items?.map((item) => ({
      ...item,
      tokens: readItem(item, lexer).map((token) =>
        token.type === 'list' && token.ordered ? splitHtmlFromItems(token, lexer) : token
      )
    }))
  }
}
