import type { Nodes, Root } from 'hast'
import { shownTextColors, TEXT_COLORS } from '../../../shared/markdown-embed-blocks/text-colors'

let pen: OffscreenCanvasRenderingContext2D | null | undefined

/** What the name of a color stands for; empty for one that is not seen. A worker asks as well. */
function rgbOfName(name: string): string {
  pen ??= typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d')
  if (!pen) {
    return name
  }
  const context = pen
  // Given a word that is no color, it keeps the one it had.
  const [one, other] = ['#000000', '#ffffff'].map((before) => {
    context.fillStyle = before
    context.fillStyle = name
    return String(context.fillStyle)
  })
  return one === other && one.startsWith('#') ? one : ''
}

/** The colors of a text in both themes, for `layout-blocks.css` to pick from. */
export type TextColorLook = { classes: string[]; style: string }

/** Null when there is anything but colors in `style`. */
export function readTextColors(style: string): TextColorLook | null {
  if (!TEXT_COLORS.test(style)) {
    return null
  }
  const light = shownTextColors(style, false, rgbOfName)
  const dark = shownTextColors(style, true, rgbOfName)
  const parts = [
    { name: 'text-ink', light: light.color, dark: dark.color },
    { name: 'text-fill', light: light.backgroundColor, dark: dark.backgroundColor }
  ].filter((part) => part.light !== undefined)
  return {
    classes: parts.map(({ name }) => `orca-${name}`),
    style: parts
      .map((part) => `--${part.name}:${part.light};--${part.name}-dark:${part.dark}`)
      .join(';')
  }
}

/** Runs behind the sanitizer, which lets nothing but `TEXT_COLORS` through. */
export function rehypeTextColors(): (tree: Root) => void {
  const visit = (node: Nodes): void => {
    if (node.type === 'element' && typeof node.properties.style === 'string') {
      const look = readTextColors(node.properties.style)
      if (look) {
        node.properties.className = look.classes
        node.properties.style = look.style
      }
    }
    if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  return visit
}
