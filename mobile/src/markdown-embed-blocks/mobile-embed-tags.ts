import type MarkdownIt from 'markdown-it'
import type StateBlock from 'markdown-it/lib/rules_block/state_block.mjs'
import type StateCore from 'markdown-it/lib/rules_core/state_core.mjs'
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs'
import type { Code } from 'mdast'
import {
  matchMarkdownEmbedTag,
  mentionsMarkdownEmbedTag,
  replaceMarkdownEmbedTags
} from '../../../src/shared/markdown-embed-blocks/embed-tag'
import {
  markdownEmbedTagCode,
  unmarkedImagePath
} from '../../../src/shared/markdown-embed-blocks/embed-tag-code'
import type { Token } from '../components/markdown/blocks/mobile-markdown-code-nodes'
import type { MathEnv } from '../components/markdown/math/mobile-markdown-math'
import { mathClosed } from '../components/markdown/math/mobile-markdown-math-nodes'
import { holdLayoutTags, layoutTagLine, releaseLayoutTags } from './mobile-layout-tags'

const EMBED_TAG = 'embed_tag'
/** The parser takes this character out of every source, so it can stand where a tag was. */
const CUT = '\0'
const BREAKS = new Set(['softbreak', 'hardbreak'])

/** A tag on lines of its own. In a chat, one whose end is missing is still being written. */
function tagBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const { src, blkIndent } = state
  const start = state.bMarks[startLine]! + state.tShift[startLine]!
  if (state.sCount[startLine]! - blkIndent >= 4 || src[start] !== '<') {
    return false
  }
  const env: MathEnv = state.env
  const closed = matchMarkdownEmbedTag(src, start)
  const tag = closed ?? matchMarkdownEmbedTag(src, start, env.chatMath)
  if (!tag) {
    return false
  }
  let next = startLine + 1
  // A quote or list that ends inside the tag holds only a part of it.
  while (
    next < endLine &&
    state.bMarks[next]! < tag.end &&
    (state.isEmpty(next) || state.sCount[next]! >= blkIndent)
  ) {
    next += 1
  }
  if (closed && state.eMarks[next - 1]! < closed.end) {
    return false
  }
  // Without the marks a quote puts before each line.
  const written = state.getLines(startLine, next, blkIndent, false).trimStart()
  const { end } = matchMarkdownEmbedTag(written, 0, true) ?? { end: 0 }
  // Text beside the tag makes the line a paragraph.
  if (end === 0 || written.slice(end).trim()) {
    return false
  }
  if (!silent) {
    const token = state.push('fence', EMBED_TAG, 0)
    token.block = true
    token.content = written.slice(0, end)
    token.map = [startLine, next]
    token.meta = { closed: closed !== null }
    state.line = next
  }
  return true
}

function tagInText(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state
  const tag = src[pos] === '<' ? matchMarkdownEmbedTag(src, pos) : null
  if (!tag || tag.end > state.posMax) {
    return false
  }
  if (!silent) {
    state.push(EMBED_TAG, '', 0).content = src.slice(pos, tag.end)
  }
  state.pos = tag.end
  return true
}

/** The runs of text around the tags of a paragraph, and the tags. */
function partsOf(children: readonly Token[]): (Token | Token[])[] {
  const parts: (Token | Token[])[] = []
  let run: Token[] = []
  const endRun = (): void => {
    const isBlank = ({ type, content }: Token): boolean =>
      BREAKS.has(type) || (type === 'text' && !content.trim())
    const from = run.findIndex((token) => !isBlank(token))
    if (from !== -1) {
      const text = run.slice(from)
      while (isBlank(text.at(-1)!)) {
        text.pop()
      }
      if (text[0]!.type === 'text') {
        text[0]!.content = text[0]!.content.trimStart()
      }
      parts.push(text)
    }
    run = []
  }
  for (const child of children) {
    if (child.type === EMBED_TAG) {
      endRun()
      parts.push(child)
    } else {
      run.push(child)
    }
  }
  endRun()
  return parts
}

/** Each tag becomes a block of its own, out of the paragraph or raw HTML it was written in. */
function placeTags(state: StateCore): void {
  const { tokens } = state
  const placed: Token[] = []
  const place = (type: string, from: Token, holds: Partial<Token>): void => {
    const { map, level } = from
    placed.push(Object.assign(new state.Token(type, '', 0), { block: true, map, level }, holds))
  }
  const placeTag = (from: Token, content: string): void =>
    place('fence', from, { tag: EMBED_TAG, content })
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!
    const children = token.children ?? []
    for (const child of children) {
      if (child.type === 'image') {
        child.attrSet('src', unmarkedImagePath(child.attrGet('src') ?? ''))
      }
    }
    if (token.type === 'html_block' && mentionsMarkdownEmbedTag(token.content)) {
      const tags: string[] = []
      const around = replaceMarkdownEmbedTags(token.content, (_, written) => {
        tags.push(written)
        return CUT
      })
      for (const [at, content] of around.split(CUT).entries()) {
        if (content.trim()) {
          place('html_block', token, { content })
        }
        if (at < tags.length) {
          placeTag(token, tags[at]!)
        }
      }
    } else if (!children.some(({ type }) => type === EMBED_TAG)) {
      placed.push(token)
    } else if (tokens[index - 1]?.type === 'paragraph_open') {
      const opening = placed.pop()!
      for (const part of partsOf(children)) {
        if (Array.isArray(part)) {
          placed.push(opening)
          place('inline', token, { children: part })
          placed.push(tokens[index + 1]!)
        } else {
          placeTag(token, part.content)
        }
      }
      index += 1
    } else {
      // A heading or a table cell holds no blocks; there a tag stays the text it is.
      for (const child of children) {
        child.type = child.type === EMBED_TAG ? 'code_inline' : child.type
      }
      placed.push(token)
    }
  }
  state.tokens = placed
}

/** Reads Feishu's `html5-block` and `whiteboard` tags as the fences that show the same thing. */
export function mobileEmbedTags(markdown: MarkdownIt): void {
  markdown.block.ruler.before('html_block', 'layout_tag_line', layoutTagLine, {
    alt: ['paragraph', 'reference', 'blockquote', 'list']
  })
  markdown.block.ruler.before('html_block', EMBED_TAG, tagBlock, {
    alt: ['paragraph', 'reference', 'blockquote']
  })
  markdown.inline.ruler.before('html_inline', EMBED_TAG, tagInText)
  markdown.core.ruler.after('inline', EMBED_TAG, placeTags)
  // Around the rule for unknown tags, which goes right before `text_join`.
  markdown.core.ruler.after(EMBED_TAG, 'hold_layout_tags', holdLayoutTags)
  markdown.core.ruler.after('text_join', 'release_layout_tags', releaseLayoutTags)
}

/** What a tag shows as; null for any other token. */
export function embedTagNode(token: Token): (Code & { closed: boolean }) | null {
  if (token.tag !== EMBED_TAG) {
    return null
  }
  const tag = matchMarkdownEmbedTag(token.content, 0, true)
  const { language, value } = tag
    ? markdownEmbedTagCode(tag, token.content)
    : { language: 'html', value: token.content }
  const [start, end] = token.map ?? [0, 0]
  return {
    type: 'code',
    lang: language,
    value,
    closed: mathClosed(token),
    position: { start: { line: start + 1, column: 1 }, end: { line: end, column: 1 } }
  }
}
