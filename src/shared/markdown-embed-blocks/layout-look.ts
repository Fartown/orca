import { over, readableOn, rgbaToHex } from '../color/rgba-contrast'
import type { LayoutTag } from './layout-tag'
import {
  DARK_PAGE,
  readEdgeColor,
  readFillColor,
  readInkColor,
  readRgba,
  type PageColor
} from './page-colors'

export type CalloutLook = {
  emoji: string
  fill: PageColor | null
  edge: PageColor | null
  ink: PageColor | null
}

type Attributes = LayoutTag['attributes']

/** The icon of a callout that names none. */
const DEFAULT_EMOJI = '💡'
const EMOJI =
  /\p{Regional_Indicator}{2}|[#*\d]\ufe0f?\u20e3|\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\ufe0f|\u200d\p{Extended_Pictographic})*/u
/** What a callout becomes in Feishu when nothing about it is written. */
const PLAIN_CALLOUT: Attributes = new Map([
  ['background-color', 'light-orange'],
  ['border-color', 'orange']
])

export function calloutLook(written: Attributes): CalloutLook {
  const attributes = written.size > 0 ? written : PLAIN_CALLOUT
  const fill = readFillColor(attributes.get('background-color'))
  const ink = readInkColor(attributes.get('text-color'))
  const behind = fill ? over(readRgba(fill.dark), DARK_PAGE) : DARK_PAGE
  return {
    emoji: EMOJI.exec(attributes.get('emoji') ?? '')?.[0] ?? DEFAULT_EMOJI,
    fill,
    edge: readEdgeColor(attributes.get('border-color')),
    ink: ink && {
      ...ink,
      dark: rgbaToHex(readableOn(readRgba(ink.dark), [behind], false, 4.5))
    }
  }
}

/** How wide a column is beside the others of its grid. */
export function columnShare(attributes: Attributes): number {
  const share = Number.parseFloat(attributes.get('width-ratio') ?? attributes.get('width') ?? '')
  return share > 0 && Number.isFinite(share) ? share : 1
}

/** What a layout tag becomes, for the sanitizers to let through on a `div`. */
export const LAYOUT_CLASSES = ['orca-callout', 'orca-grid', 'orca-column']
export const LAYOUT_ATTRIBUTES: (string | [string, RegExp])[] = [
  'dataEmoji',
  [
    'style',
    /^(?:--callout-(?:fill|edge|ink)(?:-dark)?:(?:#[\da-f]{6}|rgba?\([\d.,]+\));?)+$|^--column-share:[\d.]+$/
  ]
]

export type LayoutProperties = { className: string[]; style?: string; dataEmoji?: string }

export function layoutProperties({ name, attributes }: LayoutTag): LayoutProperties {
  const className = [`orca-${name}`]
  if (name === 'grid') {
    return { className }
  }
  if (name === 'column') {
    return { className, style: `--column-share:${columnShare(attributes)}` }
  }
  const { emoji, ...colors } = calloutLook(attributes)
  const style = Object.entries(colors)
    .flatMap(([part, color]) =>
      color ? [`--callout-${part}:${color.light};--callout-${part}-dark:${color.dark}`] : []
    )
    .join(';')
  return { className, dataEmoji: emoji, ...(style && { style }) }
}
