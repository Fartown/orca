import type { Nodes, Root } from 'hast'
import { accentInkHex } from '../color/accent-ink'
import { hexToRgb, type Rgba } from '../color/rgba-contrast'

const COLOR = String.raw`(?:#(?:[\da-f]{3}){1,2}|rgba?\([\d\s.,]+\)|[a-z]+)`
const RULE = String.raw`\s*(?:background-)?color\s*:\s*${COLOR}\s*`

/** The only style a document may give its text: colors, and nothing else. */
export const TEXT_COLORS = new RegExp(`^${RULE}(?:;${RULE})*;?\\s*$`, 'i')

function readRgb(color: string): Rgba | null {
  const [r, g, b] = (/^rgba?\(([^)]+)\)$/i.exec(color)?.[1] ?? '').split(/[\s,]+/).map(Number)
  return color.startsWith('#')
    ? hexToRgb(color)
    : [r, g, b].every(Number.isFinite)
      ? [r, g, b, 1]
      : null
}

/** The colors of a text; one that only has a background gets words that show on it in any theme. */
export function readTextColors(style: string): string | null {
  if (!TEXT_COLORS.test(style)) {
    return null
  }
  const background = /background-color\s*:\s*([^;]+?)\s*(?:;|$)/i.exec(style)?.[1]
  const rgb = background && !/(?:^|;)\s*color/i.test(style) ? readRgb(background) : null
  return rgb ? `${style.replace(/;\s*$/, '')}; color: ${accentInkHex(rgb)}` : style
}

/** Runs behind the sanitizer, which lets nothing but `TEXT_COLORS` through. */
export function rehypeTextColors(): (tree: Root) => void {
  const visit = (node: Nodes): void => {
    if (node.type === 'element' && typeof node.properties.style === 'string') {
      node.properties.style = readTextColors(node.properties.style) ?? node.properties.style
    }
    if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  return visit
}
