import { contrastRatio, luminance, over, type Rgba } from '../../color/rgba-contrast'
import { parseTerminalColor } from '../../terminal-themes/terminal-title-contrast'
import { keepsItsColours } from '../readable-diagram'
import { NOT_DRAWN_HERE, TEXTS } from './board-text'
import { asWritten } from './board-titles'

const LIGHT: Rgba = [255, 255, 255, 1]
const DARK: Rgba = [27, 27, 27, 1]

const FILLED = 'rect, circle, ellipse, path, polygon, image, use'
const LINES = 'path, line, polyline'
/** Below this share, what cannot be seen is a detail. */
const HIDDEN_SHARE = 0.02
const SQUARES = 32

type Mark = { ink: Rgba; minimum: (page: Rgba) => number; tints: readonly Rgba[] }
type Shape = { element: Element; box: DOMRect }

// Pale captions and hairlines are common on white and still show there; on a dark page they do not.
const TEXT_MINIMUM = (under: Rgba): number => (luminance(under) < 0.2 ? 3 : 1.8)
const LINE_MINIMUM = (under: Rgba): number => (luminance(under) < 0.2 ? 1.6 : 1.08)

function paint(element: Element, property: 'fill' | 'stroke'): Rgba | null {
  const style = getComputedStyle(element)
  const color = parseTerminalColor(style[property])
  const opacity =
    Number(property === 'fill' ? style.fillOpacity : style.strokeOpacity) * Number(style.opacity)
  return color && [color[0], color[1], color[2], color[3] * opacity]
}

function covers({ element, box }: Shape, x: number, y: number): boolean {
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) {
    return false
  }
  if (!(element instanceof SVGGeometryElement)) {
    return true
  }
  // Chromium before 136 takes no other point than one the drawing made.
  const point = element.ownerSVGElement?.createSVGPoint()
  const toElement = element.getScreenCTM()?.inverse()
  if (!point || !toElement) {
    return true
  }
  point.x = x
  point.y = y
  return element.isPointInFill(point.matrixTransform(toElement))
}

/** Shapes by the squares of the drawing they reach into, so that a point asks only about those near it. */
function shapesByPlace(board: DOMRect) {
  const squares = new Map<number, Shape[]>()
  const square = (at: number, from: number, length: number): number =>
    Math.min(SQUARES - 1, Math.max(0, Math.floor(((at - from) / length) * SQUARES)))
  const column = (x: number): number => square(x, board.left, board.width)
  const row = (y: number): number => square(y, board.top, board.height)
  return {
    add: (shape: Shape): void => {
      const { left, right, top, bottom } = shape.box
      for (let y = row(top); y <= row(bottom); y += 1) {
        for (let x = column(left); x <= column(right); x += 1) {
          const place = y * SQUARES + x
          const shapes = squares.get(place)
          if (shapes) {
            shapes.push(shape)
          } else {
            squares.set(place, [shape])
          }
        }
      }
    },
    near: (x: number, y: number): readonly Shape[] =>
      squares.get(row(y) * SQUARES + column(x)) ?? []
  }
}

/** The see-through fills under a point, lowest first; null where something there hides the page. */
function tintsUnder(shapes: readonly Shape[], x: number, y: number): Rgba[] | null {
  const tints: Rgba[] = []
  for (let index = shapes.length - 1; index >= 0; index -= 1) {
    const shape = shapes[index]
    if (covers(shape, x, y)) {
      const fill = paint(shape.element, 'fill')
      // A picture or a gradient has no single colour, and hides the page as well as any.
      if (!fill || fill[3] >= 0.9) {
        return null
      }
      tints.unshift(fill)
    }
  }
  return tints
}

/** What the drawing puts straight on the page, or on tints the page shows through. */
function marksOnPage(root: SVGSVGElement): Mark[] {
  const shapes = shapesByPlace(root.getBoundingClientRect())
  const marks: Mark[] = []
  for (const element of root.querySelectorAll(`${FILLED}, line, polyline, ${TEXTS}`)) {
    const box = element.getBoundingClientRect()
    if ((box.width === 0 && box.height === 0) || element.closest(NOT_DRAWN_HERE)) {
      continue
    }
    const isText = element.matches(TEXTS)
    const fill = isText || element.matches('line, polyline') ? null : paint(element, 'fill')
    const drawsFill = element.matches('image, use') || getComputedStyle(element).fill !== 'none'
    if (!isText && !element.matches(LINES) && !drawsFill) {
      continue
    }
    const x = (box.left + box.right) / 2
    const y = (box.top + box.bottom) / 2
    if (isText || !fill) {
      const words = isText ? (element.querySelector('tspan, *') ?? element) : element
      const color = isText
        ? element.localName === 'text'
          ? paint(words, 'fill')
          : parseTerminalColor(getComputedStyle(words).color)
        : paint(element, 'stroke')
      const tints = color && color[3] > 0.2 ? tintsUnder(shapes.near(x, y), x, y) : null
      if (color && tints) {
        marks.push({ ink: color, minimum: isText ? TEXT_MINIMUM : LINE_MINIMUM, tints })
      }
    }
    if (!isText && drawsFill) {
      shapes.add({ element, box })
    }
  }
  return marks
}

function hiddenShare(marks: readonly Mark[], page: Rgba): number {
  const hidden = marks.filter(({ ink, minimum, tints }) => {
    const under = tints.reduce((below, tint) => over(tint, below), page)
    return contrastRatio(over(ink, under), under) < minimum(under)
  })
  return marks.length === 0 ? 0 : hidden.length / marks.length
}

/**
 * The page a drawing needs under it to be seen in this scheme; null when it shows as it is. One in
 * colours of its own is usually made for a white page.
 */
export function boardPaper(root: SVGSVGElement, markup: string, dark: boolean): string | null {
  if (keepsItsColours(markup)) {
    return null
  }
  const [page, other] = dark ? [DARK, LIGHT] : [LIGHT, DARK]
  const marks = asWritten(root, () => marksOnPage(root))
  const hidden = hiddenShare(marks, page)
  return hidden > HIDDEN_SHARE && hiddenShare(marks, other) < hidden / 4
    ? `rgb(${other.slice(0, 3).join(' ')})`
    : null
}
