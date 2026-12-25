import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { z } from 'zod'
import {
  detectBrowserImageMimeType,
  detectImageFileExtension
} from '../../shared/file-content/image-file-signature'
import { readFeishuBoardNodes } from '../../shared/markdown-embed-blocks/feishu/board-node'
import {
  isBoardDrawing,
  writeFeishuBoardFile,
  type FeishuBoardImage
} from '../../shared/markdown-embed-blocks/feishu/feishu-board-file'
import type { LarkCli } from './lark-cli'

const EMPTY = 'whiteboard is empty'
const boardNode = z.looseObject({ id: z.string(), z_index: z.number().optional() })
type BoardNode = z.infer<typeof boardNode>
const nodesReply = z.union([
  z.object({ nodes: z.array(boardNode) }),
  z.object({ msg: z.literal(EMPTY) }).transform((): { nodes: BoardNode[] } => ({ nodes: [] }))
])
const svgReply = z.object({ svg_content: z.string() })
const downloaded = z.object({ saved_path: z.string() })

const exportArgs = (token: string, type: string): string[] =>
  ['whiteboard', '+export', '--whiteboard-token', token].concat(['--output-type', type])

const byPlace = (a: BoardNode, b: BoardNode): number =>
  (a.z_index ?? 0) - (b.z_index ?? 0) || (a.id < b.id ? -1 : 1)

/** What is drawn on a whiteboard; nothing at all on a blank one. */
export async function readBoard(lark: LarkCli, token: string): Promise<{ nodes: BoardNode[] }> {
  const { nodes } = await lark.run(exportArgs(token, 'raw'), nodesReply)
  // Feishu gives them in another order every time, which would change the saved file.
  return { nodes: nodes.toSorted(byPlace) }
}

/** Feishu does not always know what an image is, so its content decides. */
export async function downloadImage(lark: LarkCli, token: string, name: string) {
  const { saved_path } = await lark.run(
    ['docs', '+media-download', '--token', token, '--output', `./${name}`],
    downloaded
  )
  const content = await readFile(saved_path)
  const mimeType = detectBrowserImageMimeType(content)
  const kind = mimeType === 'image/svg+xml' ? 'svg' : detectImageFileExtension(content)
  return {
    content,
    mimeType: mimeType ?? `image/${kind ?? 'png'}`,
    fileName: kind ? `${name}.${kind}` : basename(saved_path)
  }
}

/** A whiteboard as an .svg file with its nodes in it; null when nothing is drawn on it. */
export async function pullBoard(
  lark: LarkCli,
  token: string,
  name: string
): Promise<string | null> {
  const board = await readBoard(lark, token)
  if (board.nodes.length === 0) {
    return null
  }
  const { svg_content } = await lark.run(exportArgs(token, 'svg'), svgReply)
  const images = new Map<string, FeishuBoardImage>()
  for (const node of readFeishuBoardNodes(board)) {
    const imageToken = node.type === 'image' ? node.image?.token : undefined
    if (imageToken && !isBoardDrawing(imageToken)) {
      const image = await downloadImage(lark, imageToken, `${name}-image-${images.size + 1}`)
      images.set(node.id, {
        mimeType: image.mimeType,
        base64: image.content.toString('base64')
      })
    }
  }
  return writeFeishuBoardFile(svg_content, board, images)
}
