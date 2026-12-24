import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { mapSettledWithConcurrency } from '../../shared/concurrency/map-with-concurrency'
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
import {
  feishuDocumentToMarkdown,
  readFeishuResources
} from '../../shared/markdown-embed-blocks/feishu/feishu-document-to-markdown'
import { RuntimeClientError } from '../runtime/connection/types'
import { readBoard, readBoardSvg } from './feishu-board'
import { reasonOf, type LarkCli } from './lark-cli'

/** Feishu limits how fast one account may ask. */
const AT_ONCE = 4

const fetched = z.object({
  document: z.object({
    document_id: z.string(),
    content: z.string(),
    reference_map: z
      .record(
        z.string(),
        z.record(z.string(), z.object({ data: z.string().optional(), path: z.string().optional() }))
      )
      .nullish()
  })
})
const downloaded = z.object({ saved_path: z.string() })

export type FeishuPullResult = {
  file: string
  boards: number
  pages: number
  images: number
  /** What could not be brought along, and why; the document still names it. */
  leftInFeishu: string[]
}

function fileName(title: string): string {
  const name = title
    // eslint-disable-next-line no-control-regex -- Windows takes no control characters in names.
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? `_${name}` : name
}

/** Saves a Feishu document as a Markdown file, with what it shows in a folder of the same name. */
export async function pullFeishuDocument(
  lark: LarkCli,
  request: { link: string; into: string; overwrite: boolean }
): Promise<FeishuPullResult> {
  const { document } = await lark.run(
    ['docs', '+fetch', '--doc', request.link, '--doc-format', 'xml', '--detail', 'full'],
    fetched
  )
  const resources = readFeishuResources(document.content)
  const name = fileName(resources.title) || document.document_id
  const file = join(request.into, `${name}.md`)
  const folder = join(request.into, name)
  const taken = [file, folder].find((path) => existsSync(path))
  if (taken && !request.overwrite) {
    throw new RuntimeClientError(
      'file_exists',
      `${taken} is already there. Add --overwrite to replace what an earlier pull saved, or choose another folder with --out <folder>.`
    )
  }

  const saved: { name: string; content: string | Buffer }[] = []
  const leftInFeishu: string[] = []
  const pages = new Map<string, string>()
  const boards = new Map<string, string | null>()
  const images = new Map<string, string>()
  const save = (fileName: string, content: string | Buffer): string => {
    saved.push({ name: fileName, content })
    return `${name}/${fileName}`
  }

  for (const [index, reference] of resources.pages.entries()) {
    const page = document.reference_map?.['html5-block']?.[reference]
    const html =
      page?.data ??
      (page?.path ? await readFile(join(lark.folder, page.path.replace(/^@/, '')), 'utf8') : null)
    if (html === null) {
      leftInFeishu.push(`page ${index + 1}: Feishu did not send it`)
    } else {
      pages.set(reference, save(`page-${index + 1}.html`, html))
    }
  }

  const drawn = await mapSettledWithConcurrency(resources.boards, AT_ONCE, (token, index) =>
    pullBoard(lark, token, `board-${index + 1}`)
  )
  for (const [index, board] of drawn.entries()) {
    if (board.status === 'rejected') {
      leftInFeishu.push(`whiteboard ${index + 1}: ${reasonOf(board.reason)}`)
    } else {
      const path = board.value === null ? null : save(`board-${index + 1}.svg`, board.value)
      boards.set(resources.boards[index], path)
    }
  }

  const pictures = await mapSettledWithConcurrency(resources.images, AT_ONCE, (token, index) =>
    downloadImage(lark, token, `image-${index + 1}`)
  )
  for (const [index, picture] of pictures.entries()) {
    if (picture.status === 'rejected') {
      leftInFeishu.push(`image ${index + 1}: ${reasonOf(picture.reason)}`)
    } else {
      const { fileName: imageName, content } = picture.value
      images.set(resources.images[index], save(imageName, content))
    }
  }

  await mkdir(saved.length > 0 ? folder : request.into, { recursive: true })
  for (const { name: fileName, content } of saved) {
    await writeFile(join(folder, fileName), content)
  }
  await writeFile(file, feishuDocumentToMarkdown(document.content, { pages, boards, images }))
  return { file, boards: boards.size, pages: pages.size, images: images.size, leftInFeishu }
}

/** Feishu does not always know what an image is, so its content decides. */
async function downloadImage(lark: LarkCli, token: string, name: string) {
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

/** The whiteboard as an .svg file with its nodes in it; null when nothing is drawn on it. */
async function pullBoard(lark: LarkCli, token: string, name: string): Promise<string | null> {
  const board = await readBoard(lark, token)
  if (board.nodes.length === 0) {
    return null
  }
  const svg = await readBoardSvg(lark, token)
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
  return writeFeishuBoardFile(svg, board, images)
}
