import { processColor } from 'react-native'
import { accentInkHex } from '../../../src/shared/color/accent-ink'
import { over, readableOn, rgbaToHex, type Rgba } from '../../../src/shared/color/rgba-contrast'
import {
  readChannels,
  readHighlightColor,
  readInkColor,
  type PageColor
} from '../../../src/shared/markdown-embed-blocks/page-colors'

const LIGHT_PAGE: Rgba = [255, 255, 255, 1]
/** What a dark page is at its lightest. */
const DARK_PAGE: Rgba = [38, 38, 38, 1]

/** The palettes are Feishu's, in which a name such as `red` is not the color it is in a style. */
function withoutName(color: string): string {
  const value = /^[a-z]+$/i.test(color) ? processColor(color) : null
  if (typeof value !== 'number') {
    return color
  }
  const channel = (shift: number): number => (value >>> shift) & 255
  return channel(24) === 0 ? '' : `rgb(${channel(16)},${channel(8)},${channel(0)})`
}

function readRgba(color: string): Rgba {
  const [r = 0, g = 0, b = 0, alpha = 1] = readChannels(color) ?? []
  return [r, g, b, alpha]
}

/** The colors of a text as the theme shows them, with words that can be read on what is behind them. */
export function shownTextColors(
  style: string,
  dark: boolean
): { color?: string; backgroundColor?: string } {
  const rules = new Map(
    style.split(';').map((rule) => {
      const [name = '', value = ''] = rule.split(':')
      return [name.trim().toLowerCase(), withoutName(value.trim())]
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
