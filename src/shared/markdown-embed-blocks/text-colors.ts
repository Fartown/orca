import { accentInkHex } from '../color/accent-ink'
import { over, readableOn, rgbaToHex, type Rgba } from '../color/rgba-contrast'
import {
  DARK_PAGE,
  readChannels,
  readHighlightColor,
  readInkColor,
  type PageColor
} from './page-colors'

const COLOR = String.raw`(?:#(?:[\da-f]{3}){1,2}|rgba?\([\d\s.,]+\)|[a-z]+)`
const RULE = String.raw`\s*(?:background-)?color\s*:\s*${COLOR}\s*`

/** The only style a document may give its text: colors, and nothing else. */
export const TEXT_COLORS = new RegExp(`^${RULE}(?:;${RULE})*;?\\s*$`, 'i')

const LIGHT_PAGE: Rgba = [255, 255, 255, 1]

function readRgba(color: string): Rgba {
  const [r = 0, g = 0, b = 0, alpha = 1] = readChannels(color) ?? []
  return [r, g, b, alpha]
}

/**
 * The colors of a text as the theme shows them, with words that can be read on what is behind them.
 * `rgbOfName` says what a name such as `red` stands for, which is another color in Feishu's palettes.
 */
export function shownTextColors(
  style: string,
  dark: boolean,
  rgbOfName: (name: string) => string
): { color?: string; backgroundColor?: string } {
  const rules = new Map(
    style.split(';').map((rule) => {
      const [name = '', value = ''] = rule.split(':').map((part) => part.trim())
      return [name.toLowerCase(), /^[a-z]+$/i.test(value) ? rgbOfName(value) : value]
    })
  )
  const shown = (color: PageColor | null): string | undefined =>
    color ? (dark ? color.dark : color.light) : undefined
  const backgroundColor = shown(readHighlightColor(rules.get('background-color')))
  const color = shown(readInkColor(rules.get('color')))
  const page = dark ? DARK_PAGE : LIGHT_PAGE
  const behind = backgroundColor ? over(readRgba(backgroundColor), page) : page
  return {
    backgroundColor,
    color: !color
      ? backgroundColor && accentInkHex(behind)
      : dark
        ? rgbaToHex(readableOn(readRgba(color), [behind], false, 4.5))
        : color
  }
}
