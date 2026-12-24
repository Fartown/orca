import { readSvgAttribute, svgNumber, unescapeXml, writeSvgAttribute } from './board-svg-markup'
import { narrowTextWidth } from './board-text-measure'

const TEXT = /(<text\b[^>]*>)([\s\S]*?)<\/text>/g
const RUN = /(<tspan\b[^>]*>)([^<]+)(?=<\/tspan>)/g

/** Letters stay as wide as in the font Feishu places them by, which few computers have. */
export function fitBoardText(svg: string): string {
  return svg.replace(TEXT, (_, opening: string, content: string) => {
    const fontSize = Number(readSvgAttribute(opening, 'font-size'))
    const isBold = readSvgAttribute(opening, 'font-weight') === 'bold'
    const fitted = content.replace(RUN, (written, run: string, text: string) => {
      const weight = readSvgAttribute(run, 'font-weight')
      const width = narrowTextWidth(unescapeXml(text), weight ? weight === 'bold' : isBold)
      return width === null || !(fontSize > 0)
        ? written
        : `${writeSvgAttribute(writeSvgAttribute(run, 'textLength', svgNumber(width * fontSize)), 'lengthAdjust', 'spacingAndGlyphs')}${text}`
    })
    return `${opening}${fitted}</text>`
  })
}
