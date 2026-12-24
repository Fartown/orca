import {
  escapeXmlText,
  readSvgAttribute,
  svgNumber,
  unescapeXml,
  writeSvgAttribute
} from './board-svg-markup'
import { BOARD_SQUARE_MARK, boardTextWidth, narrowTextWidth } from './board-text-measure'

const TEXT = /(<text\b[^>]*>)([\s\S]*?)<\/text>/g
const RUN = /(<tspan\b[^>]*>)([^<]+)(?=<\/tspan>)/g

/** Where a mark narrower than its square stands in it, as a share of the square. */
const placeOf = (mark: string): { anchor: string; share: number } =>
  /[“‘]/.test(mark)
    ? { anchor: 'end', share: 1 }
    : /[”’]/.test(mark)
      ? { anchor: 'start', share: 0 }
      : { anchor: 'middle', share: 0.5 }

/** Letters and marks stay as wide as in the font Feishu places them by, which few computers have. */
export function fitBoardText(svg: string): string {
  return svg.replace(TEXT, (_, opening: string, content: string) => {
    const fontSize = Number(readSvgAttribute(opening, 'font-size'))
    const fitted = content.replace(RUN, (written, run: string, text: string) => {
      const read = (name: string): string | null =>
        readSvgAttribute(run, name) ?? readSvgAttribute(opening, name)
      const bold = read('font-weight') === 'bold'
      const fit = (tag: string, part: string): string => {
        const width = narrowTextWidth(part, bold)
        const length = width === null ? '' : svgNumber(width * fontSize)
        const fittedTag = length
          ? writeSvgAttribute(
              writeSvgAttribute(tag, 'textLength', length),
              'lengthAdjust',
              'spacingAndGlyphs'
            )
          : tag
        return fittedTag + escapeXmlText(part)
      }
      if (!(fontSize > 0)) {
        return written
      }
      const plain = unescapeXml(text)
      const start = readSvgAttribute(run, 'x')
      // Every other part is a mark.
      const parts = plain.split(BOARD_SQUARE_MARK)
      const isWhole = read('text-anchor') !== 'start' || read('text-decoration') !== null
      if (parts.length === 1 || start === null || isWhole) {
        return fit(run, plain)
      }
      let x = Number(start)
      const placed = parts.map((part, index) => {
        const width = boardTextWidth(part, bold) * fontSize
        const isMark = index % 2 === 1
        const { anchor, share } = isMark ? placeOf(part) : { anchor: 'start', share: 0 }
        const tag = `<tspan x="${svgNumber(x + width * share)}" text-anchor="${anchor}">`
        x += width
        return part && `${isMark ? tag + part : fit(tag, part)}</tspan>`
      })
      return run + placed.join('')
    })
    return `${opening}${fitted}</text>`
  })
}
