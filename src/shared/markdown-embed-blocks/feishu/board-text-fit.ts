import {
  escapeXml,
  escapeXmlText,
  readSvgAttribute,
  svgNumber,
  unescapeXml,
  writeSvgAttribute
} from './board-svg-markup'
import { BOARD_SQUARE_MARK, boardTextWidth, narrowTextWidth } from './board-text-measure'

const TEXT = /(<text\b[^>]*>)([\s\S]*?)<\/text>/g
const RUN = /(<tspan\b[^>]*>)([^<]+)(?=<\/tspan>)/g
const LAST_Y = /.*\sy="([^"]*)"/s
const LETTERS = /([!-~–—°]+(?: +[!-~–—°]+)*| +)/

/** Marks, letters, the spaces beside them and Chinese, each of which has a place of its own. */
const piecesOf = (text: string): string[] =>
  text
    .split(BOARD_SQUARE_MARK)
    .flatMap((part) => part.split(LETTERS))
    .filter(Boolean)

/** Where a mark narrower than its square stands in it, as a share of the square. */
const placeOf = (mark: string): { anchor: string; share: number } =>
  /[“‘]/.test(mark)
    ? { anchor: 'end', share: 1 }
    : /[”’]/.test(mark)
      ? { anchor: 'start', share: 0 }
      : { anchor: 'middle', share: 0.5 }

/** Lines along words: how far below the baseline and how wide, as parts of the font size. */
const LINES: Record<string, { below: number; width: number }> = {
  underline: { below: 0.19, width: 0.05 },
  'line-through': { below: -0.4, width: 1 / 14 }
}
/** Every font has a size of its own for these; Feishu's are the same circle. */
const DOT = /[•·]/
const DOT_BELOW = -0.38
const SHARE_BEFORE: Record<string, number> = { middle: 0.5, end: 1 }

/** Letters and marks stay as wide as in the font Feishu places them by, which few computers have. */
export function fitBoardText(svg: string): string {
  return svg.replace(TEXT, (_, opening: string, content: string) => {
    const drawn: string[] = []
    const fitted = content.replace(RUN, (written, tag: string, text: string, at: number) => {
      const read = (name: string): string | null =>
        readSvgAttribute(tag, name) ?? readSvgAttribute(opening, name)
      const fontSize = Number(read('font-size'))
      if (!(fontSize > 0)) {
        return written
      }
      const bold = read('font-weight') === 'bold'
      const widthOf = (part: string): number =>
        (narrowTextWidth(part, bold) ?? boardTextWidth(part, bold)) * fontSize
      const fit = (partTag: string, part: string): string => {
        const fittedTag =
          narrowTextWidth(part, bold) === null
            ? partTag
            : writeSvgAttribute(
                writeSvgAttribute(partTag, 'textLength', svgNumber(widthOf(part))),
                'lengthAdjust',
                'spacingAndGlyphs'
              )
        return fittedTag + escapeXmlText(part)
      }
      const plain = unescapeXml(text)
      const start = readSvgAttribute(tag, 'x')
      const baseline = LAST_Y.exec(content.slice(0, at) + tag)?.[1]
      if (start === null || baseline === undefined) {
        return fit(tag, plain)
      }
      const share = SHARE_BEFORE[read('text-anchor') ?? ''] ?? 0
      const left = Number(start) - widthOf(plain) * share
      const yAt = (below: number): string => svgNumber(Number(baseline) + below * fontSize)
      const color = escapeXml(read('fill') ?? '#1f2329')
      const lines = readSvgAttribute(tag, 'text-decoration')?.split(' ') ?? []
      for (const { below, width } of lines.flatMap((name) => LINES[name] ?? [])) {
        drawn.push(
          `<path fill="none" stroke="${color}" stroke-width="${svgNumber(width * fontSize)}" d="M ${svgNumber(left)} ${yAt(below)} L ${svgNumber(left + widthOf(plain))} ${yAt(below)}"/>`
        )
      }
      const run = tag.replace(/\stext-decoration="[^"]*"/, '')
      const pieces = piecesOf(plain)
      const isOne =
        pieces.filter((piece) => piece.trim()).length < 2 && !BOARD_SQUARE_MARK.test(plain)
      if (isOne || narrowTextWidth(plain, bold) === null) {
        return fit(run, plain)
      }
      let x = left
      const placed = pieces.map((piece) => {
        const width = widthOf(piece)
        const from = x
        const start = `<tspan x="${svgNumber(from)}">`
        x += width
        if (!BOARD_SQUARE_MARK.test(piece)) {
          return `${piece.trim() ? fit(start, piece) : start + piece}</tspan>`
        }
        const place = placeOf(piece)
        const isDot = DOT.test(piece)
        if (isDot) {
          const radius = svgNumber((bold ? 0.128 : 0.1065) * fontSize)
          drawn.push(
            `<circle cx="${svgNumber(from + width / 2)}" cy="${yAt(DOT_BELOW)}" r="${radius}" fill="${color}"/>`
          )
        }
        return `<tspan x="${svgNumber(from + width * place.share)}" text-anchor="${place.anchor}"${isDot ? ' fill="none"' : ''}>${piece}</tspan>`
      })
      return writeSvgAttribute(run, 'text-anchor', 'start') + placed.join('')
    })
    return `${opening}${fitted}</text>${drawn.join('')}`
  })
}
