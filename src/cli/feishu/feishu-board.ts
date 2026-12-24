import { z } from 'zod'
import type { LarkCli } from './lark-cli'

const EMPTY = 'whiteboard is empty'
const boardNode = z.looseObject({ id: z.string(), z_index: z.number().optional() })
type BoardNode = z.infer<typeof boardNode>
const nodesReply = z.union([
  z.object({ nodes: z.array(boardNode) }),
  z.object({ msg: z.literal(EMPTY) }).transform((): { nodes: BoardNode[] } => ({ nodes: [] }))
])
const svgReply = z.object({ svg_content: z.string() })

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

export const readBoardSvg = async (lark: LarkCli, token: string): Promise<string> =>
  (await lark.run(exportArgs(token, 'svg'), svgReply)).svg_content
