import type { MarkdownLexerConfiguration, MarkdownToken } from '@tiptap/core'
import { isLayoutTagLine } from './layout-tag-tokens'

const MARKER = /^[ \t]*\S+[ \t]{1,4}/

/** The lines of an item without what they are indented by for being in it. */
function linesOf({ raw = '' }: MarkdownToken): string[] {
  const { length } = MARKER.exec(raw)?.[0] ?? ''
  return raw
    .split('\n')
    .map((line, index) =>
      line.slice(index === 0 ? length : Math.min(length, line.search(/[^ \t]|$/)))
    )
}

const isHtmlLine = (line: string, lexer: MarkdownLexerConfiguration): boolean =>
  line.trimStart().startsWith('[[') &&
  (isLayoutTagLine(line) || lexer.blockTokens(line.trim())[0]?.type === 'rawMarkdownHtmlBlock')

function readItem(item: MarkdownToken, lexer: MarkdownLexerConfiguration): MarkdownToken[] {
  const tokens = item.tokens ?? []
  const lines = linesOf(item)
  const [first, last] = [tokens[0], tokens.at(-1)]
  const textLines = first?.type === 'paragraph' ? (first.raw ?? '').split('\n').length : 0
  // Right below the text, a line that is too far in goes on that text.
  const html = lines.findIndex(
    (line, index) =>
      index > 0 && !(index < textLines && /^ {4}/.test(line)) && isHtmlLine(line, lexer)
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
    ),
    // The numbered lists in an item were taken out of it.
    ...(last?.type === 'list' && last.ordered ? [last] : [])
  ]
}

/**
 * The parser of numbered lists knows a few blocks that end the text above them, but not raw HTML, and
 * would leave that in the text as the code it travels as. It also takes one space too few off the
 * lines of an item.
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
