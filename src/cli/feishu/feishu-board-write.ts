import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { errorMessage } from '../../shared/errors/error-message'
import {
  readFeishuBoardFile,
  type FeishuBoardFile
} from '../../shared/markdown-embed-blocks/feishu/feishu-board-file'
import {
  boardToWrite,
  needsBoardAuthor
} from '../../shared/markdown-embed-blocks/feishu/feishu-board-nodes'
import type { FeishuBoardContent } from '../../shared/markdown-embed-blocks/feishu/markdown-to-feishu-document'
import { withoutNativeBoardNodes } from '../../shared/markdown-embed-blocks/native-board-nodes'
import { pullBoard } from './feishu-board'
import type { LarkCli } from './lark-cli'

const uploaded = z.object({ file_token: z.string() })
const NOT_READY = /not ready yet/i
const NOT_READY_WAITS_MS = [1000, 2000, 4000, 8000]

/** A blank whiteboard in a document, and what to call the files that go to it. */
export type BlankBoard = { documentId: string; token: string; name: string }

/** A whiteboard that was just made does not take anything for a moment. */
async function whenReady<T>(write: () => Promise<T>): Promise<T> {
  for (const wait of NOT_READY_WAITS_MS) {
    try {
      return await write()
    } catch (error) {
      if (!NOT_READY.test(errorMessage(error))) {
        throw error
      }
      await delay(wait)
    }
  }
  return write()
}

/** The new token of each picture on a whiteboard, by the id of its node. */
async function uploadImages(
  lark: LarkCli,
  { documentId, token, name }: BlankBoard,
  { images }: FeishuBoardFile
): Promise<Map<string, string>> {
  const tokens = new Map<string, string>()
  for (const [id, { mimeType, base64 }] of images) {
    const type = mimeType.replace(/^image\//, '').replace(/\+.*$/, '')
    const file = `${name}-image-${tokens.size + 1}.${type}`
    await writeFile(join(lark.folder, file), Buffer.from(base64, 'base64'))
    const { file_token } = await lark.run(
      ['docs', '+media-upload', '--doc-id', documentId, '--parent-type', 'whiteboard'].concat([
        '--parent-node',
        token,
        '--file',
        `./${file}`
      ]),
      uploaded
    )
    tokens.set(id, file_token)
  }
  return tokens
}

/** Draws on a blank whiteboard. Says what is wrong with it when it did not get what it should. */
export async function fillBoard(
  lark: LarkCli,
  blank: BlankBoard,
  content: FeishuBoardContent
): Promise<string | null> {
  const write = async (format: string, source: string, isFirst = true): Promise<void> => {
    const file = `${blank.name}.${format === 'raw' ? 'json' : format}`
    await writeFile(join(lark.folder, file), source)
    await whenReady(() =>
      lark.run(
        ['whiteboard', '+update', '--whiteboard-token', blank.token, '--input_format', format]
          .concat(['--source', `@./${file}`])
          .concat(isFirst ? ['--overwrite'] : []),
        z.unknown()
      )
    )
  }
  const writeNative = async (board: FeishuBoardFile): Promise<string | null> => {
    try {
      if (board.nodes.length === 0) {
        throw new Error('its nodes are damaged')
      }
      const imageTokens = await uploadImages(lark, blank, board)
      const author = needsBoardAuthor(board) ? await lark.account() : ''
      const { drawing, nodes } = boardToWrite(board, author, imageTokens)
      if (drawing) {
        await write('svg', drawing)
      }
      if (nodes.length > 0) {
        await write('raw', JSON.stringify({ nodes }), !drawing)
      }
      return null
    } catch (error) {
      // Better redrawn from its picture than empty.
      await write('svg', withoutNativeBoardNodes(board.svg)).catch(() => {
        throw error
      })
      return `redrawn from its picture, because ${errorMessage(error)}`
    }
  }
  try {
    if (content.kind === 'native') {
      return await writeNative(content.board)
    }
    if (content.kind === 'copy') {
      const svg = await pullBoard(lark, content.token, blank.name)
      const board = svg && readFeishuBoardFile(svg)
      return board ? await writeNative(board) : null
    }
    if (content.kind === 'code') {
      await write(content.language, content.code)
    }
    return null
  } catch (error) {
    return `left blank, because ${errorMessage(error)}`
  }
}
