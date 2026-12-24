import { readFeishuBoardNodes } from './board-node'
import { drawUndescribedBoardParts, type BoardDrawing } from './board-undescribed-parts'
import { isBoardDrawing, type FeishuBoardFile } from './feishu-board-file'

/** A whiteboard to fill with the nodes it had, and its picture. */
export type FeishuBoardCopy = FeishuBoardFile & { svg: string }

const PLACEMENT = ['id', 'parent_id', 'x', 'y', 'width', 'height', 'angle', 'z_index', 'locked']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const drawingNode = (node: Record<string, unknown>, { code, ...place }: Partial<BoardDrawing>) => ({
  ...Object.fromEntries(Object.entries(node).filter(([key]) => PLACEMENT.includes(key))),
  ...place,
  type: 'svg',
  svg: { svg_code: code }
})

/** Whether Feishu wants to know who writes these nodes: it takes no note without its author. */
export const needsBoardAuthor = ({ nodes }: FeishuBoardFile): boolean =>
  nodes.some((node) => isRecord(node) && node.type === 'sticky_note')

/** The nodes of a board as Feishu takes them for another one, where its images have new tokens. */
export function boardNodesToWrite(
  board: FeishuBoardCopy,
  author: string,
  imageTokens: ReadonlyMap<string, string>
): { nodes: unknown[] } {
  const drawings = drawUndescribedBoardParts(board.svg, readFeishuBoardNodes(board))
  return {
    nodes: board.nodes.map((node) => {
      if (!isRecord(node)) {
        return node
      }
      const id = String(node.id)
      const drawing = drawings.get(id)
      if (drawing) {
        return drawingNode(node, drawing)
      }
      if (node.type === 'sticky_note' && isRecord(node.sticky_note)) {
        return { ...node, sticky_note: { ...node.sticky_note, user_id: author } }
      }
      if (node.type === 'image') {
        const token = isRecord(node.image) ? node.image.token : undefined
        // It gives a drawing out as an image, and takes it back only as what it is.
        return isBoardDrawing(token)
          ? drawingNode(node, { code: token })
          : { ...node, image: { token: imageTokens.get(id) } }
      }
      if (node.type === 'connector') {
        const { text: _, ...connector } = node
        return connector
      }
      return node
    })
  }
}
