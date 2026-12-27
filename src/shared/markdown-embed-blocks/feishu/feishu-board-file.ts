import { boardValueAt, readNativeBoardNodes } from '../native-board-nodes'
import {
  escapeXmlText,
  readSvgAttribute,
  rewriteBoardGroups,
  withDoubleQuotes
} from './board-svg-markup'
import { restoreFeishuBoardSvg } from './feishu-board-svg'

/** Who wrote a node is nobody else's business. */
const AUTHORS = new Set(['user_id', 'creator_id', 'modifier_id'])

/** Whether an image node carries its picture as SVG, where others have the token of a file. */
export const isBoardDrawing = (token: unknown): token is string =>
  typeof token === 'string' && token.trimStart().startsWith('<')

export type FeishuBoardImage = { mimeType: string; base64: string }

/** A Feishu whiteboard as one .svg file: how it looks, and the nodes to make it a whiteboard again. */
export function writeFeishuBoardFile(
  svg: string,
  raw: unknown,
  images: ReadonlyMap<string, FeishuBoardImage>
): string {
  const addresses = new Map(
    [...images].map(([id, { mimeType, base64 }]) => [id, `data:${mimeType};base64,${base64}`])
  )
  // The token of a file only works on its own board.
  const nodes = JSON.stringify(raw, (key, value: unknown) =>
    AUTHORS.has(key) || (key === 'token' && !isBoardDrawing(value)) ? undefined : value
  )
  const metadata = `<metadata id="feishu-whiteboard">${escapeXmlText(nodes)}</metadata>`
  return restoreFeishuBoardSvg(svg, raw, addresses)
    .replace(/^\s*<\?xml[^>]*\?>\s*/, '')
    .replace(/<svg\b[^>]*>/, (root) => root + metadata)
}

export type FeishuRawNode = Record<string, unknown> & { id: string; type: string }

export type FeishuBoardFile = {
  /** The whole file, written as Feishu writes one. */
  svg: string
  /** None when they are damaged. */
  nodes: FeishuRawNode[]
  /** What an image node shows, by the id of the node. */
  images: Map<string, FeishuBoardImage>
}

const isRawNode = (value: unknown): value is FeishuRawNode =>
  typeof boardValueAt(value, 'id') === 'string' && typeof boardValueAt(value, 'type') === 'string'

/** The whiteboard in an .svg file; null when the file was not made from one. */
export function readFeishuBoardFile(file: string): FeishuBoardFile | null {
  const nodes = readNativeBoardNodes(file)
  if (nodes === null) {
    return null
  }
  const svg = withDoubleQuotes(file)
  const images = new Map<string, FeishuBoardImage>()
  rewriteBoardGroups(svg, ({ id, content }) => {
    const image = /<image\b[^>]*>/.exec(content)?.[0] ?? ''
    const data = /^data:([^;,]+);base64,(.+)$/.exec(readSvgAttribute(image, 'href') ?? '')
    if (data) {
      images.set(id, { mimeType: data[1], base64: data[2] })
    }
    return ''
  })
  return { svg, nodes: nodes.every(isRawNode) ? nodes : [], images }
}
