import { setTimeout as delay } from 'node:timers/promises'
import { existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { z } from 'zod'
import { mapSettledWithConcurrency } from '../../shared/concurrency/map-with-concurrency'
import { detectImageFileExtension } from '../../shared/file-content/image-file-signature'
import {
  boardToWrite,
  needsBoardAuthor,
  type FeishuBoardCopy
} from '../../shared/markdown-embed-blocks/feishu/feishu-board-nodes'
import {
  markdownToFeishuDocument,
  type FeishuUpload,
  type FeishuUploadFile,
  type FilesBesideMarkdown
} from '../../shared/markdown-embed-blocks/feishu/markdown-to-feishu-document'
import { RuntimeClientError } from '../runtime/connection/types'
import { readBoard } from './feishu-board'
import { reasonOf, type LarkCli } from './lark-cli'

const AT_ONCE = 3
const LARGEST_PAGE_BYTES = 500 * 1024
const TAKEN_IMAGES = new Set(['png', 'jpg', 'gif', 'webp', 'bmp', 'tiff'])
const NOT_READY = /not ready yet/i
const NOT_READY_WAITS_MS = [1000, 2000, 4000, 8000]

const created = z.object({
  document: z.object({
    document_id: z.string(),
    url: z.string(),
    new_blocks: z.array(z.object({ block_type: z.string(), block_token: z.string() })).nullish()
  }),
  warnings: z.array(z.string()).nullish(),
  local_resource_failures: z.array(z.object({ kind: z.string(), occurrence: z.number() })).nullish()
})
const uploaded = z.object({ file_token: z.string() })

export type FeishuPushResult = {
  url: string
  title: string
  boards: number
  pages: number
  /** What the new document lacks, and why. */
  left: string[]
}

/** Makes a new Feishu document of a Markdown file. It never changes one that is there. */
export async function pushMarkdownToFeishu(
  lark: LarkCli,
  request: { file: string; title: string | null; parent: string | null }
): Promise<FeishuPushResult> {
  const beside = (path: string): string => resolve(dirname(request.file), path)
  const files: FilesBesideMarkdown = {
    readText: (path) => readBeside(beside(path))?.toString('utf8') ?? null,
    imageProblem: (path) => {
      const kind = detectImageFileExtension(readBeside(beside(path)) ?? Buffer.alloc(0))
      return kind && TAKEN_IMAGES.has(kind)
        ? null
        : existsSync(beside(path))
          ? 'Feishu takes only PNG, JPEG, GIF, WebP, BMP and TIFF images'
          : 'there is no such file'
    }
  }
  const markdown = await readFile(request.file, 'utf8')
  const upload = markdownToFeishuDocument(markdown, files, request.title)
  const pages = upload.files.flatMap((file) => (file.kind === 'page' ? [file] : []))
  const tooLarge = pages.find(({ text }) => Buffer.byteLength(text) > LARGEST_PAGE_BYTES)
  if (tooLarge) {
    throw new RuntimeClientError(
      'feishu_failed',
      `Feishu takes web pages of up to 500 KB, and ${basename(tooLarge.path)} is larger. Move images and data out of it, then try again.`
    )
  }
  for (const file of upload.files) {
    await stage(lark.folder, file, beside)
  }
  await writeFile(join(lark.folder, 'document.md'), upload.content)

  const title = upload.title ?? basename(request.file, extname(request.file))
  const { document, warnings, local_resource_failures } = await lark.run(
    ['docs', '+create', '--title', title, '--doc-format', 'markdown']
      .concat(['--content', '@./document.md'])
      .concat(request.parent ? ['--parent-token', request.parent] : []),
    created
  )
  const left = upload.left.concat(
    warnings ?? [],
    (local_resource_failures ?? []).map(
      ({ kind, occurrence }) => `${kind} ${occurrence}: Feishu did not take it`
    )
  )

  const tokens = (document.new_blocks ?? []).flatMap(({ block_type, block_token }) =>
    block_type === 'whiteboard' ? [block_token] : []
  )
  const blank = await findBlankBoards(lark, tokens, upload.boards)
  const native = upload.boards.flatMap((board) => (board ? [board] : []))
  const filled = await mapSettledWithConcurrency(native, AT_ONCE, async (board, index) => {
    if (board.nodes.length > 0) {
      await fillBoard(lark, document.document_id, blank[index], board, `board-${index + 1}`)
    }
  })
  for (const [index, result] of filled.entries()) {
    if (result.status === 'rejected') {
      left.push(`whiteboard ${index + 1}: ${reasonOf(result.reason)}`)
    }
  }
  return {
    url: document.url,
    title,
    boards: tokens.length,
    pages: pages.length,
    left
  }
}

function readBeside(path: string): Buffer | null {
  try {
    return readFileSync(path)
  } catch {
    return null
  }
}

async function stage(
  folder: string,
  file: FeishuUploadFile,
  beside: (path: string) => string
): Promise<void> {
  const target = join(folder, file.path)
  await mkdir(dirname(target), { recursive: true })
  await (file.kind === 'copy'
    ? copyFile(beside(file.of), target)
    : writeFile(target, file.kind === 'image' ? Buffer.from(file.base64, 'base64') : file.text))
}

/** The new whiteboards that wait for nodes, in the order of the document. */
async function findBlankBoards(
  lark: LarkCli,
  tokens: readonly string[],
  boards: FeishuUpload['boards']
): Promise<(string | undefined)[]> {
  if (!boards.some(Boolean)) {
    return []
  }
  if (tokens.length === boards.length) {
    return tokens.filter((_, index) => boards[index])
  }
  // Feishu makes no whiteboard of a drawing it cannot read, so the places no longer match.
  const found = await mapSettledWithConcurrency(tokens, AT_ONCE, (token) => readBoard(lark, token))
  return tokens.filter((_, index) => {
    const board = found[index]
    return board.status === 'fulfilled' && board.value.nodes.length === 0
  })
}

async function fillBoard(
  lark: LarkCli,
  documentId: string,
  token: string | undefined,
  board: FeishuBoardCopy,
  name: string
): Promise<void> {
  if (!token) {
    throw new Error('Feishu did not make it')
  }
  const imageTokens = new Map<string, string>()
  for (const [id, { mimeType, base64 }] of board.images) {
    const type = mimeType.replace(/^image\//, '').replace(/\+.*$/, '')
    const file = `${name}-image-${imageTokens.size + 1}.${type}`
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
    imageTokens.set(id, file_token)
  }
  const author = needsBoardAuthor(board) ? await lark.account() : ''
  const { drawing, nodes } = boardToWrite(board, author, imageTokens)
  const write = async (format: 'raw' | 'svg', content: string, isFirst: boolean): Promise<void> => {
    const file = `${name}.${format === 'raw' ? 'json' : 'svg'}`
    await writeFile(join(lark.folder, file), content)
    await whenReady(() =>
      lark.run(
        ['whiteboard', '+update', '--whiteboard-token', token, '--input_format', format]
          .concat(['--source', `@./${file}`])
          .concat(isFirst ? ['--overwrite'] : []),
        z.unknown()
      )
    )
  }
  try {
    if (drawing) {
      await write('svg', drawing, true)
    }
    if (nodes.length > 0) {
      await write('raw', JSON.stringify({ nodes }), !drawing)
    }
  } catch (error) {
    // Better redrawn from its picture than empty.
    await write('svg', board.svg, true)
    throw new Error(`redrawn from its picture, because ${reasonOf(error)}`)
  }
}

/** A whiteboard that was just made does not take anything for a moment. */
async function whenReady<T>(write: () => Promise<T>): Promise<T> {
  for (const wait of NOT_READY_WAITS_MS) {
    try {
      return await write()
    } catch (error) {
      if (!NOT_READY.test(reasonOf(error))) {
        throw error
      }
      await delay(wait)
    }
  }
  return write()
}
