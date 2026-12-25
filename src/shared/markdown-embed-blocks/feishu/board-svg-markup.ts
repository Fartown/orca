/** One group of an exported board: what Feishu drew for the node with this id. */
export type BoardSvgGroup = { id: string; opening: string; content: string }

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export const escapeXmlText = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const escapeXml = (text: string): string => escapeXmlText(text).replace(/"/g, '&quot;')

export const unescapeXml = (text: string): string =>
  text.replace(/&(amp|lt|gt|quot|apos);/g, (written, name: string) => NAMED[name] ?? written)

/** Drawings have more digits than a screen has pixels. */
export const svgNumber = (value: number): string => String(Math.round(value * 1000) / 1000)

export function readSvgAttribute(tag: string, name: string): string | null {
  const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
  return value === undefined ? null : unescapeXml(value)
}

export function writeSvgAttribute(tag: string, name: string, value: string): string {
  const written = ` ${name}="${escapeXml(value)}"`
  const existing = new RegExp(`\\s${name}="[^"]*"`)
  return existing.test(tag)
    ? tag.replace(existing, () => written)
    : tag.replace(/^<[\w-]+/, (start) => start + written)
}

/** Where the group whose content starts at `start` is closed. */
function closingIndex(markup: string, start: number): number {
  const tag = /<g\b[^>]*>|<\/g>/g
  tag.lastIndex = start
  let depth = 1
  for (let found = tag.exec(markup); found; found = tag.exec(markup)) {
    depth += found[0] === '</g>' ? -1 : found[0].endsWith('/>') ? 0 : 1
    if (depth === 0) {
      return found.index
    }
  }
  return -1
}

const TAG_WITH_SINGLE_QUOTES = /<[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>/gi
const ATTRIBUTE = /(\s[\w:.-]+)\s*=\s*(?:("[^"]*")|'([^']*)')/g

/** Every attribute as Feishu's export writes it: a formatter may have put it in single quotes. */
export const withDoubleQuotes = (svg: string): string =>
  /=\s*'/.test(svg)
    ? svg.replace(TAG_WITH_SINGLE_QUOTES, (tag) =>
        tag.replace(
          ATTRIBUTE,
          (_, name: string, written?: string, value = '') =>
            `${name}=${written ?? `"${value.replaceAll('"', '&quot;')}"`}`
        )
      )
    : svg

/** Every group that stands for a node, the ones inside another first, as `rewrite` returns it. */
export function rewriteBoardGroups(
  markup: string,
  rewrite: (group: BoardSvgGroup) => string
): string {
  const opening = /<g\b[^>]*\sid="([^"]*)"[^>]*>/g
  let result = ''
  let copied = 0
  for (let found = opening.exec(markup); found; found = opening.exec(markup)) {
    const start = found.index + found[0].length
    const end = found[0].endsWith('/>') ? -1 : closingIndex(markup, start)
    if (end >= 0) {
      const content = rewriteBoardGroups(markup.slice(start, end), rewrite)
      result += markup.slice(copied, found.index)
      result += rewrite({ id: unescapeXml(found[1]), opening: found[0], content })
      copied = end + '</g>'.length
      opening.lastIndex = copied
    }
  }
  return result + markup.slice(copied)
}

/** Feishu's screen takes the size of a shadow in dots, of which screens have two to a pixel. */
const SHADOW_SCALE = 0.5

/** Turns the shadows of an export into those on screen, or, for Feishu to read, back. */
export const scaleBoardShadows = (svg: string, isBack = false): string =>
  svg.replace(/<filter id="shadow-[\s\S]*?<\/filter>/g, (filter) =>
    filter.replace(
      /\s(stdDeviation|dx|dy)="([^"]*)"/g,
      (_, name, size) =>
        ` ${name}="${svgNumber(isBack ? size / SHADOW_SCALE : size * SHADOW_SCALE)}"`
    )
  )

export const boardGroupMarkup = ({ opening, content }: BoardSvgGroup): string =>
  `${opening}${content}</g>`
