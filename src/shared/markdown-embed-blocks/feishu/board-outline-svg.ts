import type { FeishuBoardNode } from './board-node'
import { boardOutlinePath, boardRectanglePath } from './board-outline-path'
import { readSvgAttribute, svgNumber, writeSvgAttribute } from './board-svg-markup'

const numbers = (tag: string, names: readonly string[]): number[] =>
  names.map((name) => Number(readSvgAttribute(tag, name) ?? 0))

const withNumbers = (tag: string, values: Record<string, number>): string =>
  Object.entries(values).reduce(
    (written, [name, value]) => writeSvgAttribute(written, name, svgNumber(value)),
    tag
  )

const lineWidth = (tag: string): number =>
  (readSvgAttribute(tag, 'stroke') ?? 'none') === 'none'
    ? 0
    : Number(readSvgAttribute(tag, 'stroke-width') ?? 1)

/** A rectangle whose line stays inside it; `radius` is how round it is on the outside. */
export function insetBoardRect(tag: string, radius: number): string {
  const [x, y, width, height] = numbers(tag, ['x', 'y', 'width', 'height'])
  const line = lineWidth(tag)
  const corner = Math.max(0, radius - line / 2)
  return withNumbers(tag, {
    x: x + line / 2,
    y: y + line / 2,
    width: Math.max(0, width - line),
    height: Math.max(0, height - line),
    rx: corner,
    ry: corner
  })
}

function insetEllipse(tag: string): string {
  const [rx, ry] = numbers(tag, ['rx', 'ry'])
  const half = lineWidth(tag) / 2
  return withNumbers(tag, { rx: Math.max(0, rx - half), ry: Math.max(0, ry - half) })
}

/** Only the inner half of the line is seen, over all of what fills the shape. */
function cutInside(tag: string, clipId: string): string {
  const outline = tag.replace(/\s(?:fill|stroke|filter)[\w-]*="[^"]*"/g, '')
  const doubled = withNumbers(tag, { 'stroke-width': lineWidth(tag) * 2 })
  const shadow = /\sfilter="[^"]*"/.exec(tag)?.[0] ?? ''
  const cut = writeSvgAttribute(doubled.replace(shadow, ''), 'clip-path', `url(#${clipId})`)
  // The shadow falls outside of what is cut.
  return `<clipPath id="${clipId}">${outline}</clipPath>${shadow ? `<g${shadow}>${cut}</g>` : cut}`
}

const withPath = (tag: string, d: string): string => writeSvgAttribute(tag, 'd', d)

/** The export draws these as circles, and with corners that grow; Feishu stretches them. */
function restoreStates(content: string, { composite_shape, width, height }: FeishuBoardNode) {
  if (composite_shape?.type === 'state_concurrence') {
    return content.replace(/<path\b([^>]*?)\sd="[^"]*"([^>]*)\/>/, (_, before, after) => {
      const size = `width="${svgNumber(width)}" height="${svgNumber(height)}"`
      return `<rect x="0" y="0" ${size} rx="6" ry="6"${before}${after}/>`
    })
  }
  const once = content.replace(/(<circle\b[^>]*\sr="([^"]*)"\/>)<circle\b[^>]*\sr="\2"\/>/, '$1')
  return once.replace(/<circle\b[^>]*\/>/g, (circle) => {
    const share = Number(readSvgAttribute(circle, 'r')) / Math.min(width, height)
    const stretched = circle.replace('<circle', '<ellipse').replace(/\sr="[^"]*"/, '')
    return withNumbers(stretched, { rx: width * share, ry: height * share })
  })
}

/** The head of a person ends where the body starts, however tall that makes it. */
const restoreHead = (content: string): string =>
  content.replace(
    /<circle\b([^>]*?)\sr="([^"]*)"([^>]*)\/>(?=<path\b[^>]*\sd="M \S+ (\S+))/,
    (circle, before, radius, after, neck) => {
      const height = Number(neck) - Number(readSvgAttribute(circle, 'cy'))
      return `<ellipse${before} rx="${radius}" ry="${svgNumber(height)}"${after}/>`
    }
  )

/** The small part with two pins in the corner of a component, whatever line that one has. */
const COMPONENT_ICON = {
  fromRight: 30,
  y: 8,
  width: 1.6,
  d: 'M 4 3.75 L 4 1.875 A 1.875 1.875 0 0 1 5.875 0 L 20 0 A 2 2 0 0 1 22 2 L 22 16 A 2 2 0 0 1 20 18 L 5.875 18 A 1.875 1.875 0 0 1 4 16.125 L 4 14.25 L 1 14.25 A 1 1 0 0 1 0 13.25 L 0 11.25 A 1 1 0 0 1 1 10.25 L 4 10.25 M 4 14.25 L 7 14.25 A 1 1 0 0 0 8 13.25 L 8 11.25 A 1 1 0 0 0 7 10.25 L 4 10.25 L 4 7.75 L 1 7.75 A 1 1 0 0 1 0 6.75 L 0 4.75 A 1 1 0 0 1 1 3.75 L 4 3.75 M 4 7.75 L 7 7.75 A 1 1 0 0 0 8 6.75 L 8 4.75 A 1 1 0 0 0 7 3.75 L 4 3.75'
}

function restoreComponentIcon(icon: string, { width }: FeishuBoardNode): string {
  const place = `translate(${svgNumber(width - COMPONENT_ICON.fromRight)}, ${COMPONENT_ICON.y})`
  const drawn = withNumbers(withPath(icon, COMPONENT_ICON.d), {
    'stroke-width': COMPONENT_ICON.width
  })
  return writeSvgAttribute(drawn, 'transform', place)
}

const SAME_LINE_AGAIN = /(<path\b[^>]*\sd="([^"]*)"\/>)(<path\b[^>]*\sd="\2"\/>)/
const OPEN_LINE_AGAIN = /(<path\b[^>]*\sd="([^"]*)) Z"\/><path\b[^>]*\sd="\2"\/>/
const WHOLE_RING = /(<path\b[^>]*\sfill="none"[^>]*\sd="M [^C"]*(?:C [^C"]*){2})C [^"]*"/

/** Lines the export closes, or draws once more on the other side, where a board has none. */
function restoreLines(content: string, type: string, node: FeishuBoardNode): string {
  switch (type) {
    case 'actor':
      return restoreHead(content)
    case 'component_shape2':
      return content.replace(/<path\b[^>]*\sfill="none"[^>]*\/>/, (icon) =>
        restoreComponentIcon(icon, node)
      )
    case 'component_assembly':
    case 'component_interface':
      return content.replace(SAME_LINE_AGAIN, (_, filled: string, __, drawn: string) =>
        writeSvgAttribute(filled, 'stroke', readSvgAttribute(drawn, 'stroke') ?? 'none')
      )
    case 'data_store2':
    case 'data_store3':
      return content.replace(OPEN_LINE_AGAIN, '$1"/>')
    case 'cylinder':
    case 'flow_chart_cylinder':
    case 'horiz_cylinder': {
      const dash = /\sstroke-dasharray="[^"]*"/.exec(content)?.[0] ?? ''
      return content.replace(WHOLE_RING, (_, front: string) => `${front.trimEnd()}"${dash}`)
    }
    case 'note_shape':
      return content.replace(/ Z"\/>(?!.*<path)/s, '"/>')
    default:
      return content
  }
}

const PILLS = new Set(['round_rect2', 'flow_chart_round_rect2'])

/** How round each corner is on the outside of the line, from the top left one on. */
function outerRadii(tag: string, node: FeishuBoardNode): number[] {
  const side = Math.min(node.width, node.height)
  if (PILLS.has(node.composite_shape?.type ?? '')) {
    return Array(4).fill(side / 2)
  }
  const own = node.style?.border_radius
  const [exported] = numbers(tag, ['rx'])
  return [own?.top_left, own?.top_right, own?.bottom_right, own?.bottom_left].map((radius) => {
    const middle = radius ?? exported
    return middle > 0 ? Math.min(middle + lineWidth(tag) / 2, side / 4) : 0
  })
}

const SHAPE = /<(rect|ellipse|path)\b[^>]*\/>/g

/**
 * Feishu keeps the line around a shape inside it, so that shapes next to each other never share
 * one. Its export draws most lines on the edge, half of them outside. Lines in a shape stay.
 */
export function restoreBoardOutline(
  exported: string,
  node: FeishuBoardNode,
  clipId: string
): string {
  const type = node.composite_shape?.type ?? ''
  const content = restoreLines(
    type.startsWith('state_') ? restoreStates(exported, node) : exported,
    type,
    node
  )
  if (type === 'actor') {
    return content
  }
  let cuts = 0
  return content.replace(SHAPE, (tag, name: string) => {
    const width = lineWidth(tag)
    const isOnlyLine = name === 'path' && readSvgAttribute(tag, 'fill') === 'none'
    if (isOnlyLine && type !== 'component_shape') {
      return tag
    }
    const isCut = width > 0 && (name === 'path' || /\sstroke-(?:dasharray|opacity)="/.test(tag))
    let drawn = tag
    if (name === 'path') {
      const own = node.style?.border_radius
      const d = readSvgAttribute(tag, 'd') ?? ''
      drawn = withPath(
        tag,
        own && type === 'round_rect'
          ? boardRectanglePath(node, outerRadii(tag, node))
          : boardOutlinePath(d, type, node, width / 2)
      )
    } else if (name === 'rect') {
      const radii = outerRadii(tag, node)
      const isEven = radii.every((radius) => radius === radii[0])
      if (!isCut && isEven) {
        return insetBoardRect(tag, radii[0])
      }
      const line = tag
        .replace('<rect', '<path')
        .replace(/\s(?:x|y|width|height|rx|ry)="[^"]*"/g, '')
      drawn = withPath(line, boardRectanglePath(node, radii))
    } else if (!isCut) {
      return insetEllipse(tag)
    }
    if (width === 0) {
      return drawn
    }
    cuts += 1
    return cutInside(drawn, `${clipId}-${cuts}`)
  })
}
