import { hexToRgb, readableOn, rgbaToHex, type Rgba } from '../color/rgba-contrast'

/** A color of a document, and what Feishu draws in its place on a dark page. */
export type PageColor = { light: string; dark: string }

/** Feishu's name for a color, its value as a document has it, and its value on a dark page. */
const FILLS = `
light-red 254,241,241 240,91,86,0.22
light-orange 255,245,235 242,150,44,0.17
light-yellow 254,255,240 245,226,49,0.13
light-green 240,251,239 84,194,72,0.17
light-blue 240,244,255 76,136,255,0.21
light-purple 246,241,254 151,98,245,0.24
light-gray 245,246,247 41,41,41,0.6
medium-red 253,226,226 240,91,86,0.36
medium-orange 254,234,210 242,150,44,0.28
medium-yellow 255,255,204 245,226,49,0.21
medium-green 217,245,214 84,194,72,0.28
medium-blue 225,234,255 76,136,255,0.35
medium-purple 236,226,254 151,98,245,0.4
medium-gray 242,243,245 41,41,41
gray 239,240,241 55,55,55`

const EDGES = `
red 249,142,139 158,56,54
orange 255,186,107 189,112,23
yellow 255,242,88 232,209,0
green 142,224,133 51,148,40
blue 130,167,252 40,81,163
purple 173,130,247 101,51,189
gray 222,224,227 67,67,67
light-red 251,191,188 107,40,39
light-orange 254,212,164 132,81,23
light-yellow 255,246,122 199,179,0
light-green 183,237,177 41,107,34
light-blue 186,206,253 32,62,120
light-purple 205,178,250 77,38,145
light-gray 239,240,241 55,55,55`

const INKS = `
red 216,57,49 250,120,115
orange 222,120,2 245,165,74
yellow 220,155,4 252,212,86
green 46,161,33 109,209,98
blue 36,91,219 112,160,255
purple 100,37,208 164,114,252
gray 143,149,158 117,117,117`

const HIGHLIGHTS = `
light-red 251,191,188 240,91,86,0.28
light-orange 254,212,164,0.8 242,150,44,0.22
light-yellow 255,246,122,0.8 245,226,49,0.16
light-green 183,237,177,0.8 84,194,72,0.22
light-blue 186,206,253,0.7 76,136,255,0.28
light-purple 205,178,250,0.7 151,98,245,0.31
light-gray 242,243,245 67,67,67,0.4
medium-gray 222,224,227,0.8 80,80,80,0.5
red 247,105,100 240,91,86,0.47
orange 255,165,61 242,150,44,0.36
yellow 255,233,40 245,226,49,0.26
green 98,210,86 84,194,72,0.36
blue 78,131,253,0.55 76,136,255,0.46
purple 147,90,246,0.55 151,98,245,0.51
gray 187,191,196 95,95,95,0.6`

/** What a dark page of Orca is at its lightest. */
export const DARK_PAGE: Rgba = [38, 38, 38, 1]

const css = (channels: string): string =>
  `${channels.split(',').length > 3 ? 'rgba' : 'rgb'}(${channels})`

/** The numbers of a color, with how much it covers after them unless that is all. */
export function readChannels(written: string): number[] | null {
  if (/^#(?:[\da-f]{3}){1,2}$/.test(written)) {
    return hexToRgb(written).slice(0, 3)
  }
  const channels = (/^rgba?\(([^()]+)\)$/.exec(written)?.[1] ?? '')
    .trim()
    .split(/[\s,/]+/)
    .map(Number)
  const [r, g, b, alpha] = channels
  return (channels.length === 3 || channels.length === 4) &&
    [r, g, b].every((channel) => channel >= 0 && channel <= 255) &&
    (alpha === undefined || (alpha >= 0 && alpha <= 1))
    ? alpha === 1
      ? [r, g, b]
      : channels
    : null
}

export function readRgba(color: string): Rgba {
  const [r = 0, g = 0, b = 0, alpha = 1] = readChannels(color) ?? []
  return [r, g, b, alpha]
}

function colorReader(
  rows: string,
  onDark: (channels: number[]) => string
): (written: string | undefined) => PageColor | null {
  let colors: Map<string, PageColor> | undefined
  return (written = '') => {
    colors ??= new Map(
      rows
        .trim()
        .split('\n')
        .flatMap((row) => {
          const [name, light, dark] = row.split(' ')
          const color = { light: css(light), dark: css(dark) }
          return [
            [name, color],
            [light, color]
          ]
        })
    )
    const name = written.trim().toLowerCase()
    const channels = readChannels(name)
    const key = channels?.join(',') ?? name
    return colors.get(key) ?? (channels && { light: css(key), dark: onDark(channels) })
  }
}

const faint = ([r, g, b]: number[]): string => css(`${r},${g},${b},0.25`)

/** What a callout is filled with. Null for what is no color, here and below. */
export const readFillColor = colorReader(FILLS, faint)
/** The same for the cell of a table, where Feishu's lightest gray is not quite opaque. */
export const readCellColor = colorReader(`${FILLS}\nlight-gray 245,246,247,0.9 41,41,41,0.6`, faint)
export const readEdgeColor = colorReader(EDGES, (channels) => css(channels.join(',')))
export const readInkColor = colorReader(INKS, ([r, g, b]) =>
  rgbaToHex(readableOn([r, g, b, 1], [DARK_PAGE], false, 4.5))
)
/** What is behind a stretch of text. */
export const readHighlightColor = colorReader(HIGHLIGHTS, faint)
