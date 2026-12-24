import { nearestBoardLineWidth } from './board-connector-svg'
import { readFeishuBoardNodes } from './board-node'
import { readUndescribedBoardParts, type BoardPicture } from './board-undescribed-parts'
import { isBoardDrawing, type FeishuBoardFile } from './feishu-board-file'

/** A whiteboard to fill with the nodes it had, and its picture. */
export type FeishuBoardCopy = FeishuBoardFile & { svg: string }

/** What makes a whiteboard the same again: first a drawing, if any, then nodes around its parts. */
export type FeishuBoardContent = { drawing: string; nodes: Record<string, unknown>[] }

const PLACEMENT = ['id', 'parent_id', 'x', 'y', 'width', 'height', 'angle', 'z_index', 'locked']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const pictureNode = (node: Record<string, unknown>, { code, ...place }: Partial<BoardPicture>) => ({
  ...Object.fromEntries(Object.entries(node).filter(([key]) => PLACEMENT.includes(key))),
  ...place,
  type: 'svg',
  svg: { svg_code: code }
})

/** Whether Feishu wants to know who writes these nodes: it takes no note without its author. */
export const needsBoardAuthor = ({ nodes }: FeishuBoardFile): boolean =>
  nodes.some((node) => isRecord(node) && node.type === 'sticky_note')

/** A board as Feishu takes it for another one, where its images have new tokens. */
export function boardToWrite(
  board: FeishuBoardCopy,
  author: string,
  imageTokens: ReadonlyMap<string, string>
): FeishuBoardContent {
  const { drawing, drawn, pictures, widths } = readUndescribedBoardParts(
    board.svg,
    readFeishuBoardNodes(board)
  )
  const write = (id: string, node: Record<string, unknown>): Record<string, unknown> => {
    const picture = pictures.get(id)
    if (picture) {
      return pictureNode(node, picture)
    }
    if (node.type === 'sticky_note' && isRecord(node.sticky_note)) {
      return { ...node, sticky_note: { ...node.sticky_note, user_id: author } }
    }
    if (node.type === 'image') {
      const token = isRecord(node.image) ? node.image.token : undefined
      // It gives a drawing out as an image, and takes it back only as what it is.
      return isBoardDrawing(token)
        ? pictureNode(node, { code: token })
        : { ...node, image: { token: imageTokens.get(id) } }
    }
    const { text: _, ...textless } = node
    const known = node.type === 'connector' ? textless : node
    const width = widths.get(id)
    return width !== undefined && isRecord(node.style)
      ? { ...known, style: { ...node.style, border_width: nearestBoardLineWidth(width) } }
      : known
  }
  const nodes = board.nodes.filter(isRecord).map((node) => ({ id: String(node.id), node }))
  // Feishu puts a node where its z_index says, among those that are on the board already.
  const layers = nodes.filter(({ node }) => !node.parent_id).map(({ id }) => id)
  return {
    drawing,
    nodes: nodes
      .filter(({ id }) => !drawn.has(id))
      .map(({ id, node }) => ({
        ...write(id, node),
        z_index: node.parent_id ? node.z_index : layers.indexOf(id)
      }))
  }
}
