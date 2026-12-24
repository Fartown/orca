import type { FeishuBoardNode } from './board-node'
import { insetBoardOutline } from './board-outline-svg'
import {
  boardGroupMarkup,
  escapeXml,
  readSvgAttribute,
  svgNumber,
  unescapeXml,
  writeSvgAttribute,
  type BoardSvgGroup
} from './board-svg-markup'
import { BOARD_ASCENT, BOARD_LINE_HEIGHT } from './board-text-measure'
import { readBoardParagraphs } from './board-text-runs'

const CORNER = 4

/** The export draws these two as circles and with corners that grow; Feishu stretches them. */
function restoreStateShape(content: string, node: FeishuBoardNode): string {
  const { width, height } = node
  if (node.composite_shape?.type === 'state_concurrence') {
    return content.replace(/<path\b([^>]*?)\sd="[^"]*"([^>]*)\/>/, (_, before, after) => {
      const size = `width="${svgNumber(width)}" height="${svgNumber(height)}"`
      return `<rect x="0" y="0" ${size} rx="${CORNER}" ry="${CORNER}"${before}${after}/>`
    })
  }
  if (node.composite_shape?.type !== 'state_end') {
    return content
  }
  return content.replace(/<circle\b[^>]*\/>/g, (circle) => {
    const share = Number(readSvgAttribute(circle, 'r')) / Math.min(width, height)
    const stretched = circle.replace('<circle', '<ellipse').replace(/\sr="[^"]*"/, '')
    return writeSvgAttribute(
      writeSvgAttribute(stretched, 'rx', svgNumber(width * share)),
      'ry',
      svgNumber(height * share)
    )
  })
}

/** Text that does not fit is cut off in Feishu, and runs out of the shape in its export. */
function cutOverflow(content: string, node: FeishuBoardNode, clipId: string): string {
  const text = /<text\b[^>]*>/.exec(content)
  const baselines = [...content.matchAll(/<tspan x="[^"]*" y="([-\d.]+)"/g)].map(([, y]) =>
    Number(y)
  )
  if (!text || baselines.length === 0) {
    return content
  }
  const fontSize = Number(readSvgAttribute(text[0], 'font-size'))
  const top = baselines[0] - fontSize * BOARD_ASCENT
  const bottom = (baselines.at(-1) ?? 0) + fontSize * (BOARD_LINE_HEIGHT - BOARD_ASCENT)
  const isCylinder = node.composite_shape?.type === 'cylinder'
  // The front of a cylinder is round at the bottom as well.
  const end = isCylinder ? node.height - 10 : node.height - Math.min(Math.max(top - 2, 0), 8)
  const allowed =
    isCylinder || node.composite_shape?.type === 'flow_chart_cylinder' ? end : node.height
  if (bottom <= allowed + fontSize * 0.3) {
    return content
  }
  const clip = `<clipPath id="${clipId}"><rect x="-99999" y="-99999" width="199998" height="${svgNumber(99999 + end)}"/></clipPath>`
  return content.replace(
    text[0],
    () => clip + writeSvgAttribute(text[0], 'clip-path', `url(#${clipId})`)
  )
}

const LINKED = /<tspan\b[^>]*\sfill="#3370ff"[^>]*>([^<]*)<\/tspan>/g

/** The export colors a link and drops where it goes. */
function restoreLinks(content: string, node: FeishuBoardNode): string {
  const links = readBoardParagraphs(node.text ?? {})
    .flatMap(({ runs }) => runs)
    .filter(({ href }) => href && /^(?:https?|mailto):/i.test(href))
  let left = links[0]?.text.trim() ?? ''
  return content.replace(LINKED, (written, text: string) => {
    const words = unescapeXml(text).trim()
    const href = links[0]?.href
    if (!href || !words || !left.startsWith(words)) {
      return written
    }
    left = left.slice(words.length).trim()
    if (!left) {
      links.shift()
      left = links[0]?.text.trim() ?? ''
    }
    return `<a href="${escapeXml(href)}">${written}</a>`
  })
}

/** Everything drawn with text in it, besides notes and connectors. */
export function restoreBoardShape(
  group: BoardSvgGroup,
  node: FeishuBoardNode,
  clipId: string
): string {
  let content = restoreLinks(group.content, node)
  if (node.type === 'composite_shape') {
    content = insetBoardOutline(restoreStateShape(content, node), node)
    content = cutOverflow(content, node, clipId)
  }
  if (/\sfill-opacity="/.test(group.opening)) {
    // Only the shape is see-through in Feishu, not what is written in it.
    content = content.replace(/<text\b(?![^>]*\sfill-opacity=)/g, '<text fill-opacity="1"')
  }
  return boardGroupMarkup({ ...group, content })
}

/** A branch leaves its parent straight; the export rounds that corner as well. */
const BRANCH = /(M (\S+) (\S+) L )\S+ (\S+) A \S+ \S+ \S+ \S+ \S+ (\S+) ([^\s"]+)/

export function restoreBoardMindMapNode(group: BoardSvgGroup, node: FeishuBoardNode): string {
  const content = restoreLinks(group.content, node)
    .replace(BRANCH, (_, start, x, y, turnY, endX, endY) =>
      Number(y) === Number(turnY)
        ? `${start}${endX} ${y} L ${endX} ${endY}`
        : `${start}${x} ${endY} L ${endX} ${endY}`
    )
    .replace(/<rect\b[^>]*\/>/, (outline) => insetBoardOutline(outline, node))
  return boardGroupMarkup({ ...group, content })
}

const TITLE = /(<text\b[^>]*\sx="([^"]*)"[^>]*>)([^<]+)(?=<\/text>)/

export function restoreBoardSection(group: BoardSvgGroup, node: FeishuBoardNode): string {
  const radius = String(node.style?.border_radius?.top_left ?? CORNER)
  const content = group.content
    .replace(/<rect\b[^>]*\/>/, (frame) =>
      insetBoardOutline(
        writeSvgAttribute(writeSvgAttribute(frame, 'rx', radius), 'ry', radius),
        node
      )
    )
    .replace(TITLE, '$1<tspan x="$2">$3</tspan>')
  return boardGroupMarkup({ ...group, content })
}
