import { widenBoardCanvas } from './board-canvas'
import { readFeishuBoardNodes } from './board-node'
import {
  readBoardArrowReaches,
  restoreBoardArrows,
  restoreBoardConnector
} from './board-connector-svg'
import { restoreBoardMindMapNode, restoreBoardSection, restoreBoardShape } from './board-shape-svg'
import { BOARD_STICKY_DEFINITIONS, restoreBoardSticky } from './board-sticky-svg'
import {
  boardGroupMarkup,
  rewriteBoardGroups,
  scaleBoardShadows,
  writeSvgAttribute
} from './board-svg-markup'
import { fitBoardText } from './board-text-fit'

/** Browsers squeeze punctuation that meets, which Feishu does not. */
const KEEP_PUNCTUATION_WIDE = 'text-spacing-trim:space-all'
const FONTS = "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif"

/** The export writes a share of 100 as if it were one of 255. */
const restoreOpacity = (svg: string): string =>
  svg.replace(/rgba\((\d+, \d+, \d+), ([\d.]+)\)/g, (_, color, opacity) => {
    const share = Math.min(1, Math.round(Number(opacity) * 255) / 100)
    return share === 1 ? `rgb(${color})` : `rgba(${color}, ${share})`
  })

/** Browsers do not fade a part of a text by its opacity, which quotations are written with. */
const restoreFadedText = (svg: string): string =>
  svg.replace(/(<tspan\b[^>]*?\s)opacity="/g, '$1fill-opacity="')

/**
 * The drawing of a whiteboard as Feishu shows it on screen. Its SVG export leaves out how notes set
 * their text, how wide lines are and where the words on them stand; `raw` is the export with the
 * nodes, and `images` holds what each image node shows as a data address.
 */
export function restoreFeishuBoardSvg(
  svg: string,
  raw: unknown,
  images: ReadonlyMap<string, string>
): string {
  const nodes = new Map(readFeishuBoardNodes(raw).map((node) => [node.id, node]))
  const reaches = readBoardArrowReaches(svg)
  const arrowScales = new Map<string, number>()
  let parts = 0
  let hasNotes = false
  const drawn = rewriteBoardGroups(
    restoreFadedText(scaleBoardShadows(restoreOpacity(svg))),
    (group) => {
      const node = nodes.get(group.id)
      if (!node) {
        return boardGroupMarkup(group)
      }
      parts += 1
      const clipId = `feishu-cut-${parts}`
      switch (node.type) {
        case 'sticky_note':
          hasNotes = true
          return restoreBoardSticky(group, node)
        case 'connector':
          return restoreBoardConnector(group, node, clipId, reaches, arrowScales)
        case 'section':
          return restoreBoardSection(group, node)
        case 'mind_map':
          return restoreBoardMindMapNode(group, node)
        case 'image': {
          const address = images.get(node.id)
          const content = address
            ? group.content.replace(/<image\b[^>]*>/, (image) =>
                writeSvgAttribute(image, 'href', address)
              )
            : group.content
          return boardGroupMarkup({ ...group, content })
        }
        default:
          return restoreBoardShape(group, node, clipId)
      }
    }
  )
  const definitions = hasNotes ? `<defs>${BOARD_STICKY_DEFINITIONS}</defs>` : ''
  return fitBoardText(widenBoardCanvas(restoreBoardArrows(drawn, arrowScales), nodes))
    .replace(
      /<svg\b[^>]*>/,
      (root) => writeSvgAttribute(root, 'style', KEEP_PUNCTUATION_WIDE) + definitions
    )
    .replaceAll('font-family="Noto Sans SC"', () => `font-family="${FONTS}"`)
}
