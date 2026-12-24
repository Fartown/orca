import type { MarkdownLexerConfiguration, MarkdownToken } from '@tiptap/core'

/** The text of a list item, and after it the raw HTML that has a line of it for itself. */
function splitText(token: MarkdownToken, lexer: MarkdownLexerConfiguration): MarkdownToken[] {
  const lines = (token.raw ?? '').split('\n')
  const block = lines.findIndex(
    (line, index) =>
      index > 0 &&
      line.trimStart().startsWith('[[') &&
      lexer.blockTokens(line.trim())[0]?.type === 'rawMarkdownHtmlBlock'
  )
  if (block === -1) {
    return [token]
  }
  const text = lines.slice(0, block).join('\n')
  return [
    { type: 'paragraph', raw: text, tokens: lexer.inlineTokens(text) },
    ...lexer.blockTokens(lines.slice(block).join('\n').trim())
  ]
}

/**
 * Raw HTML on a line of its own ends the text above it. The parser of numbered lists knows a few
 * blocks that do, but not this one, and would leave it in the text as the code it travels as.
 */
export function splitHtmlFromItems(
  list: MarkdownToken,
  lexer: MarkdownLexerConfiguration
): MarkdownToken {
  return {
    ...list,
    items: list.items?.map((item) => ({
      ...item,
      tokens: item.tokens?.flatMap((token) =>
        token.type === 'paragraph'
          ? splitText(token, lexer)
          : token.type === 'list' && token.ordered
            ? splitHtmlFromItems(token, lexer)
            : token
      )
    }))
  }
}
