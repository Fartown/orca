/** What Feishu gives a block of its own, wherever it is written. */
const PICTURE_NAMES = 'img|whiteboard|html5-block'
const ATTRIBUTES = `(?:"[^"]*"|'[^']*'|[^"'>])*`
const TAG = new RegExp(`(<[a-z/!]${ATTRIBUTES}>)`, 'i')
const PICTURE_TAG = new RegExp(`<(/?)(?:${PICTURE_NAMES})(?=[\\s/>])`, 'i')
const PICTURE = new RegExp(
  `(<img\\b${ATTRIBUTES}>|<whiteboard\\b${ATTRIBUTES}></whiteboard>|<html5-block\\b${ATTRIBUTES}></html5-block>)`,
  'i'
)
const STARTS_WITH_PICTURE = new RegExp(`^\\s*<(?:${PICTURE_NAMES})\\b`, 'i')
const MARK = /^<(\/?)(a|b|code|del|em|i|ins|p|s|span|strike|strong|u)(?=[\s/>])/i
const HEADING = /(<(h[1-6])\b[^>]*>)([\s\S]*?)<\/\2>/gi

export const holdsPictureTag = (html: string): boolean => PICTURE_TAG.exec(html)?.[1] === ''
export const startsWithPicture = (html: string): boolean => STARTS_WITH_PICTURE.test(html)

/** A heading keeps its words together, with what is not words around it. */
function freeHeading(opening: string, name: string, inside: string): string {
  const parts = inside.split(PICTURE)
  const first = parts.findIndex((part) => part.trim() && !PICTURE.test(part))
  const pictures = parts.map((part) => (PICTURE.test(part) ? part : ''))
  const words = parts.map((part) => (PICTURE.test(part) ? '' : part)).join('')
  return first === -1
    ? pictures.join('')
    : [...pictures.slice(0, first), `${opening}${words.trim()}</${name}>`]
        .concat(pictures.slice(first))
        .join('')
}

/**
 * Feishu drops a picture inside a mark or a link, and the words after one in a paragraph or a
 * heading. So each mark, link and paragraph ends before a picture and starts again after it.
 */
export function freePictures(html: string): string {
  if (!holdsPictureTag(html)) {
    return html
  }
  const open: { name: string; tag: string }[] = []
  /** How many of them are written, from the outermost. */
  let written = 0
  let result = ''
  let blank = ''
  const closeTo = (count: number): void => {
    for (; written > count; written -= 1) {
      result += `</${open[written - 1].name}>`
    }
  }
  for (const part of html.split(TAG)) {
    const [, slash, name] = MARK.exec(part) ?? []
    const picture = PICTURE_TAG.exec(part)
    if (name && slash) {
      const started = open.findLastIndex((mark) => mark.name.toLowerCase() === name.toLowerCase())
      if (started !== -1) {
        closeTo(started)
        open.length = started
      }
    } else if (name) {
      open.push({ name, tag: part })
    } else if (picture) {
      closeTo(picture[1] ? written : 0)
      result += part
      blank = ''
    } else if (/^(?:\s*|<br\b.*)$/is.test(part)) {
      blank += part
    } else {
      result += open.length > 0 && written === 0 ? '' : blank
      result += open
        .slice(written)
        .map(({ tag }) => tag)
        .join('')
      result += part
      written = open.length
      blank = ''
    }
  }
  closeTo(0)
  return result.replace(HEADING, (heading, opening: string, name: string, inside: string) =>
    holdsPictureTag(inside) ? freeHeading(opening, name, inside) : heading
  )
}

/** The words of freed XML and the pictures between them. */
export const splitAtPictures = (xml: string): { isPicture: boolean; xml: string }[] =>
  xml
    .split(PICTURE)
    .filter((part) => part.trim())
    .map((part) => ({ isPicture: PICTURE.test(part), xml: part }))
