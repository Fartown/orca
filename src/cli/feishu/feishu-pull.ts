import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { escapeWindowsDeviceName } from '../../shared/browser/downloads/browser-download-filename'
import { mapSettledWithConcurrency } from '../../shared/concurrency/map-with-concurrency'
import { errorMessage } from '../../shared/errors/error-message'
import {
  feishuDocumentToMarkdown,
  readFeishuResources
} from '../../shared/markdown-embed-blocks/feishu/feishu-document-to-markdown'
import { downloadImage, pullBoard } from './feishu-board'
import type { LarkCli } from './lark-cli'
import { findReplaced, saveTogether } from './save-together'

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

export type FeishuPullResult = {
  file: string
  boards: number
  pages: number
  images: number
  /** What could not be brought along, and why; the document still names it. */
  leftInFeishu: string[]
}

/** A name for files that go to any computer, and that a link can hold as it is. */
function fileName(title: string): string {
  const name = title
    // eslint-disable-next-line no-control-regex -- Windows takes no control characters in names.
    .replace(/[\\/:*?"<>|\u0000-\u001f]+|%(?=[\da-f]{2})/gi, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return escapeWindowsDeviceName(name, 'win32')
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
  await findReplaced(file, 'file', request.overwrite)
  if (resources.pages.length + resources.boards.length + resources.images.length > 0) {
    await findReplaced(folder, 'folder', request.overwrite)
  }

  const saved: { path: string; content: string | Buffer }[] = []
  const leftInFeishu: string[] = []
  const pages = new Map<string, string>()
  const boards = new Map<string, string | null>()
  const images = new Map<string, string>()
  const save = (fileName: string, content: string | Buffer): string => {
    saved.push({ path: join(folder, fileName), content })
    return `${name}/${fileName}`
  }

  for (const [index, reference] of resources.pages.entries()) {
    const { data, path } = document.reference_map?.['html5-block']?.[reference] ?? {}
    const html =
      data ??
      (path &&
        (await readFile(join(lark.folder, path.replace(/^@/, '')), 'utf8').catch(() => null)))
    if (typeof html === 'string') {
      pages.set(reference, save(`page-${index + 1}.html`, html))
    } else {
      leftInFeishu.push(`page ${index + 1}: Feishu did not send it`)
    }
  }

  const drawn = await mapSettledWithConcurrency(resources.boards, AT_ONCE, (token, index) =>
    pullBoard(lark, token, `board-${index + 1}`)
  )
  for (const [index, board] of drawn.entries()) {
    if (board.status === 'rejected') {
      leftInFeishu.push(`whiteboard ${index + 1}: ${errorMessage(board.reason)}`)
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
      leftInFeishu.push(`image ${index + 1}: ${errorMessage(picture.reason)}`)
    } else {
      const { fileName: imageName, content } = picture.value
      images.set(resources.images[index], save(imageName, content))
    }
  }

  const markdown = feishuDocumentToMarkdown(document.content, { pages, boards, images })
  await saveTogether(request.into, [...saved, { path: file, content: markdown }], request.overwrite)
  return { file, boards: boards.size, pages: pages.size, images: images.size, leftInFeishu }
}
