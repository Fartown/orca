import { decodeHtmlEntities } from '../text/html-entities'

export { decodeHtmlEntities as decodeHtmlText }

/** Feishu's Markdown writes a web page and a drawing as these two tags instead of as fences. */
export type MarkdownEmbedTag = {
  name: 'html5-block' | 'whiteboard'
  attributes: ReadonlyMap<string, string>
  /** What is written between the tags. */
  content: string
  /** Where the source goes on after the element. */
  end: number
}

const NAMES = 'html5-block|whiteboard'
const OPENING = new RegExp(
  `<(${NAMES})((?:\\s+[^\\s"'<>/=]+(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?)*)\\s*(/?)>`,
  'iy'
)
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
/** What a tag points at when its content is kept somewhere else. */
const REFERENCES = ['path', 'data-ref', 'token', 'src']

/** A comment, or a tag with its attributes, whose values may hold anything. */
const PAGE_PART = /<!--|<(\/?)([a-z][^\s/>]*)(?=[\s/>])[^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>/gi
/** To a browser what is written in these is text until they are closed. */
const TEXT_ELEMENTS = new Set(['script', 'style', 'textarea', 'title'])

type TagPlace = { opens: boolean; start: number; end: number }

/** The next `name` tag that a browser reading the page would take for one. */
function nextTagOfPage(source: string, name: string, from: number): TagPlace | null {
  const parts = new RegExp(PAGE_PART)
  parts.lastIndex = from
  for (let part = parts.exec(source); part; part = parts.exec(source)) {
    const element = part[2]?.toLowerCase()
    if (element === name) {
      return { opens: !part[1], start: part.index, end: parts.lastIndex }
    }
    if (element === undefined || (!part[1] && TEXT_ELEMENTS.has(element))) {
      const closing = new RegExp(element === undefined ? '-->' : `</${element}`, 'gi')
      closing.lastIndex = parts.lastIndex
      if (!closing.test(source)) {
        return null
      }
      parts.lastIndex = closing.lastIndex
    }
  }
  return null
}

function nextTagWritten(pattern: string, source: string, from: number): TagPlace | null {
  const tag = new RegExp(pattern, 'gim')
  tag.lastIndex = from
  const found = tag.exec(source)
  return found && { opens: !found[2], start: found.index + found[1].length, end: tag.lastIndex }
}

/** The tag that ends the block, or the opening one that shows it was never closed. */
function nextTag(source: string, name: string, from: number, takesRest: boolean): TagPlace | null {
  const written = `<(/?)${name}(?=[\\s/>])[^<>]*>`
  if (name === 'html5-block' || /^\s*</.test(source.slice(from, from + 200))) {
    // A script or comment that is left open hides the end too; that one has a line to itself.
    const tag =
      nextTagOfPage(source, name, from) ??
      nextTagWritten(`(^[ \\t>]*)${written}(?=[ \\t]*$)`, source, from)
    if (tag || takesRest) {
      return tag
    }
  }
  return nextTagWritten(`()${written}`, source, from)
}

/**
 * The tag that starts at `index`, or null when there is none there or it is never closed. With
 * `takesRest`, one that has a line to itself goes on to the end of the source instead: the rest of
 * it is still being written.
 */
export function matchMarkdownEmbedTag(
  source: string,
  index: number,
  takesRest = false
): MarkdownEmbedTag | null {
  OPENING.lastIndex = index
  const opening = OPENING.exec(source)
  if (!opening) {
    return null
  }
  const name = opening[1].toLowerCase() === 'whiteboard' ? 'whiteboard' : 'html5-block'
  const attributes = new Map<string, string>()
  let closed = opening[3] === '/'
  for (const [, key, double, single, bare] of opening[2].matchAll(ATTRIBUTE)) {
    // An unquoted value takes the slash of `/>` with it.
    closed ||= bare?.endsWith('/') === true && opening[0].endsWith(`${bare}>`)
    const value = double ?? single ?? (closed ? bare?.replace(/\/$/, '') : bare) ?? ''
    attributes.set(key.toLowerCase(), decodeHtmlEntities(value))
  }
  const start = index + opening[0].length
  if (closed) {
    return { name, attributes, content: '', end: start }
  }
  const next = nextTag(source, name, start, takesRest)
  if (next && !next.opens) {
    return { name, attributes, content: source.slice(start, next.start), end: next.end }
  }
  if (REFERENCES.some((key) => attributes.get(key))) {
    return { name, attributes, content: '', end: start }
  }
  return takesRest && !next && /^[ \t]*(?:[\r\n]|$)/.test(source.slice(start, start + 200))
    ? { name, attributes, content: source.slice(start), end: source.length }
    : null
}

const MENTION = new RegExp(`<(?:${NAMES})[\\s/>]`, 'i')

export const mentionsMarkdownEmbedTag = (source: string): boolean => MENTION.test(source)

/** Every tag in `source` that is not itself inside another one, replaced. */
export function replaceMarkdownEmbedTags(
  source: string,
  replace: (tag: MarkdownEmbedTag, written: string) => string
): string {
  let result = ''
  let copied = 0
  const mention = new RegExp(MENTION, 'gi')
  for (let found = mention.exec(source); found; found = mention.exec(source)) {
    const tag = matchMarkdownEmbedTag(source, found.index)
    if (tag) {
      result += source.slice(copied, found.index)
      result += replace(tag, source.slice(found.index, tag.end))
      copied = tag.end
      mention.lastIndex = tag.end
    }
  }
  return result + source.slice(copied)
}

const SEALED = new RegExp(`<(?:${NAMES}) data-written="([^"]*)"/>`, 'g')

/**
 * Turns every tag into one that spells out how it was written, for code that reads Markdown and
 * HTML: nothing in a page's own text is taken for either, and equal ones were written alike.
 */
export const sealMarkdownEmbedTags = (source: string): string =>
  replaceMarkdownEmbedTags(source, ({ name }, written) => {
    const spelled = written.replace(
      /[\s<>"`~[\]%]/g,
      (char) => `%${char.charCodeAt(0).toString(16).padStart(4, '0')}`
    )
    return `<${name} data-written="${spelled}"/>`
  })

/** Lets `rewrite` change a document without seeing what is written in its tags. */
export const rewriteAroundMarkdownEmbedTags = (
  source: string,
  rewrite: (source: string) => string
): string =>
  rewrite(sealMarkdownEmbedTags(source)).replace(SEALED, (_, spelled: string) =>
    spelled.replace(/%([\da-f]{4})/g, (_, code: string) =>
      String.fromCharCode(Number.parseInt(code, 16))
    )
  )
