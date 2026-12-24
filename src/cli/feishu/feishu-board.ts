import { z } from 'zod'
import type { LarkCli } from './lark-cli'

const EMPTY = 'whiteboard is empty'
const nodesReply = z.union([
  z.object({ nodes: z.array(z.unknown()) }),
  z.object({ msg: z.literal(EMPTY) }).transform(() => ({ nodes: [] }))
])
const svgReply = z.object({ svg_content: z.string() })

const exportArgs = (token: string, type: string): string[] =>
  ['whiteboard', '+export', '--whiteboard-token', token].concat(['--output-type', type])

/** What is drawn on a whiteboard; nothing at all on a blank one. */
export const readBoard = (lark: LarkCli, token: string): Promise<{ nodes: unknown[] }> =>
  lark.run(exportArgs(token, 'raw'), nodesReply)

export const readBoardSvg = async (lark: LarkCli, token: string): Promise<string> =>
  (await lark.run(exportArgs(token, 'svg'), svgReply)).svg_content
