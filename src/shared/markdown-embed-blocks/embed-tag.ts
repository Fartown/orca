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

const NAMED_CHARACTERS: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0'
}

export function decodeHtmlText(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,4}));/gi,
    (written, decimal, hex, name) => {
      const code = decimal ? Number(decimal) : hex ? Number.parseInt(hex, 16) : null
      return code === null
        ? (NAMED_CHARACTERS[name.toLowerCase()] ?? written)
        : code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : written
    }
  )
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
    attributes.set(key.toLowerCase(), decodeHtmlText(value))
  }
  const start = index + opening[0].length
  if (closed) {
    return { name, attributes, content: '', end: start }
  }
  // Another opening tag before the closing one means this one was left open.
  const next = new RegExp(`<(/?)${name}(?=[\\s/>])[^<>]*>?`, 'gi')
  next.lastIndex = start
  const closing = next.exec(source)
  if (closing?.[1] && closing[0].endsWith('>')) {
    return {
      name,
      attributes,
      content: source.slice(start, closing.index),
      end: closing.index + closing[0].length
    }
  }
  if (REFERENCES.some((key) => attributes.get(key))) {
    return { name, attributes, content: '', end: start }
  }
  return takesRest && !closing && /^[ \t]*(?:[\r\n]|$)/.test(source.slice(start, start + 200))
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
