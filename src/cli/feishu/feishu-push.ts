import { existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { z } from 'zod'
import { mapWithConcurrency } from '../../shared/concurrency/map-with-concurrency'
import { detectImageFileExtension } from '../../shared/file-content/image-file-signature'
import {
  markdownToFeishuDocument,
  type FeishuUploadFile,
  type FilesBesideMarkdown
} from '../../shared/markdown-embed-blocks/feishu/markdown-to-feishu-document'
import { readBoard } from './feishu-board'
import { fillBoard } from './feishu-board-write'
import type { LarkCli } from './lark-cli'

const AT_ONCE = 3
const TAKEN_IMAGES = new Set(['png', 'jpg', 'gif', 'webp', 'bmp', 'tiff'])

const created = z.object({
  document: z.object({
    document_id: z.string(),
    url: z.string(),
    new_blocks: z.array(z.object({ block_type: z.string(), block_token: z.string() })).nullish()
  }),
  warnings: z.array(z.string()).nullish(),
  local_resource_failures: z.array(z.object({ kind: z.string(), occurrence: z.number() })).nullish()
})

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
  const isAsAsked = !warnings?.length && !local_resource_failures?.length
  const blanks = await findBlankBoards(lark, tokens, upload.boards.length, isAsAsked)
  const problems = blanks
    ? await mapWithConcurrency(upload.boards, AT_ONCE, (board, index) => {
        const blank = { token: blanks[index], name: `board-${index + 1}` }
        return fillBoard(lark, { documentId: document.document_id, ...blank }, board)
      })
    : upload.boards.map(({ kind }) =>
        kind === 'blank'
          ? null
          : 'left blank, because Feishu does not say which of the new ones it is'
      )
  for (const [index, problem] of problems.entries()) {
    if (problem) {
      left.push(`${upload.boards[index].label}: ${problem}`)
    }
  }
  return {
    url: document.url,
    title,
    boards: tokens.length,
    pages: upload.files.filter(({ kind }) => kind === 'page').length,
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

/** The whiteboards that wait to be filled, in order; null when it cannot be told which they are. */
async function findBlankBoards(
  lark: LarkCli,
  tokens: readonly string[],
  count: number,
  isAsAsked: boolean
): Promise<readonly string[] | null> {
  if (tokens.length === count && isAsAsked) {
    return tokens
  }
  // Feishu may leave one out, and makes some by itself of what it takes for a diagram.
  const found = await mapWithConcurrency(tokens, AT_ONCE, (token) => readBoard(lark, token)).catch(
    () => null
  )
  const blank = found && tokens.filter((_, index) => found[index].nodes.length === 0)
  return blank?.length === count ? blank : null
}
