import type { PhrasingContent } from 'mdast'
import type { Token } from '../blocks/mobile-markdown-code-nodes'
import { TEXT_COLORS } from '../../../../../src/shared/markdown-embed-blocks/text-colors'
import { plainText } from './mobile-markdown-plain-text'
import { attrValue } from './mobile-markdown-preview-html'

// Inline HTML tags desktop's sanitized renderer draws (GitHub's allowlist), as spans. Tags outside it
// keep only their text, as before.
export const SPAN_TAGS = new Set([
  'a',
  'b',
  'strong',
  'i',
  'em',
  'del',
  's',
  'strike',
  'code',
  'sub',
  'sup',
  'kbd',
  'ins',
  'u'
])
const OPEN_TAG = /^<([a-z]+)(?:\s[^<>]*)?>$/i

const CLOSE_TAG = /^<\/([a-z]+)\s*>$/i
/** How far back a closing tag looks for its opener; unclosed tags beyond that stay text. */
const MAX_OPEN_TAGS = 32
type OpenTag = { tag: string; index: number; href: string; colors: string }
type TagPair = Omit<OpenTag, 'index'> & { close: number }
const pairsByTokens = new WeakMap<readonly Token[], Map<number, TagPair>>()

/** The colors a `<span>` gives its text, written as its style. */
function colorsOf(tag: string): string {
  const style = attrValue(tag, 'style')
  return TEXT_COLORS.test(style) ? style : ''
}

/** Each drawn inline tag's opening token index, with its tag and closing token index. One pass per
 *  inline run, so a run of unclosed tags stays linear. */
export function inlineTagPairs(tokens: readonly Token[]): Map<number, TagPair> {
  const cached = pairsByTokens.get(tokens)
  if (cached) {
    return cached
  }
  const pairs = new Map<number, TagPair>()
  const open: OpenTag[] = []
  tokens.forEach((token, index) => {
    const content = token.type === 'html_inline' ? token.content.trim() : ''
    const opened = OPEN_TAG.exec(content)?.[1]?.toLowerCase()
    const closed = CLOSE_TAG.exec(content)?.[1]?.toLowerCase()
    const colors = opened === 'span' ? colorsOf(content) : ''
    // A plain span only counts for which end belongs to a colored one around it.
    const counts = opened === 'span' && (colors || open.some((entry) => entry.colors))
    if (opened && (counts || SPAN_TAGS.has(opened))) {
      const href = opened === 'a' ? attrValue(content, 'href') : ''
      open.push({ tag: opened, index, href, colors })
      open.splice(0, open.length - MAX_OPEN_TAGS)
    } else if (closed) {
      const at = open.findLastIndex((entry) => entry.tag === closed)
      if (at !== -1) {
        const { index: from, ...tag } = open[at]!
        pairs.set(from, { ...tag, close: index })
        open.length = at
      }
    }
  })
  for (const { index, ...tag } of open) {
    // As in a browser, a span that is not closed ends with its paragraph.
    if (tag.colors && tokens[index]!.level === 0) {
      pairs.set(index, { ...tag, close: tokens.length })
    }
  }
  pairsByTokens.set(tokens, pairs)
  return pairs
}

/** The span a paired tag draws, from the spans between its tags. */
export function inlineTagNode(
  { tag, href, colors }: Omit<TagPair, 'close'>,
  children: PhrasingContent[]
): PhrasingContent {
  switch (tag) {
    case 'a':
      // An anchor without an href (a named target) keeps only its text.
      return href
        ? { type: 'link', url: href, children }
        : { type: 'htmlSpan', tag: 'span', children }
    case 'b':
    case 'strong':
      return { type: 'strong', children }
    case 'i':
    case 'em':
      return { type: 'emphasis', children }
    case 'del':
    case 's':
    case 'strike':
      return { type: 'delete', children }
    case 'code':
      // Tags inside the code keep only their text, as the HTML would show.
      return {
        type: 'inlineCode',
        value: children
          .filter((child) => child.type !== 'html')
          .map(plainText)
          .join('')
      }
    case 'u':
      return { type: 'htmlSpan', tag: 'ins', children }
    default:
      return { type: 'htmlSpan', tag, ...(colors && { colors }), children }
  }
}
