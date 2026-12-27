import type { FeishuBoardNode } from './board-node'
import { insetBoardRect, restoreBoardOutline } from './board-outline-svg'
import {
  boardGroupMarkup,
  escapeXml,
  readSvgAttribute,
  unescapeXml,
  writeSvgAttribute,
  type BoardSvgGroup
} from './board-svg-markup'
import { BOARD_TEXT_GROUP, restoreBoardTextPlace, setBoardQuotesApart } from './board-text-area'
import { readBoardParagraphs } from './board-text-runs'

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
    const text = content.search(BOARD_TEXT_GROUP)
    const end = text < 0 ? content.length : text
    content = restoreBoardOutline(content.slice(0, end), node, clipId) + content.slice(end)
  }
  if (node.type === 'composite_shape' || node.type === 'text_shape') {
    content = restoreBoardTextPlace(content, node, clipId)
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
  const content = setBoardQuotesApart(restoreLinks(group.content, node), node.text?.vertical_align)
    .replace(BRANCH, (_, start, x, y, turnY, endX, endY) =>
      Number(y) === Number(turnY)
        ? `${start}${endX} ${y} L ${endX} ${endY}`
        : `${start}${x} ${endY} L ${endX} ${endY}`
    )
    .replace(/<rect\b[^>]*\/>/, (frame) =>
      insetBoardRect(frame, Number(readSvgAttribute(frame, 'rx') ?? 0))
    )
  return boardGroupMarkup({ ...group, content })
}

/** The export cuts a title to the width its section has at full size. */
const FULL_TITLE = 'data-section-title'
const TITLE = /(<text\b[^>]*\sx="([^"]*)"[^>]*>)([^<]+)(?=<\/text>)/

export function restoreBoardSection(group: BoardSvgGroup, node: FeishuBoardNode): string {
  const content = group.content
    .replace(/<rect\b[^>]*\/>/, (frame) =>
      insetBoardRect(frame, node.style?.border_radius?.top_left ?? 4)
    )
    .replace(TITLE, '$1<tspan x="$2">$3</tspan>')
  const title = node.section?.title
  const opening = title ? writeSvgAttribute(group.opening, FULL_TITLE, title) : group.opening
  return boardGroupMarkup({ ...group, opening, content })
}
