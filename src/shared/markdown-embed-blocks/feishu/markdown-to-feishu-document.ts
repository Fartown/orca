import { parse } from 'yaml'
import type { MarkdownEmbedTag } from '../embed-tag'
import { languageOfEmbedFile, markdownEmbedTagCode, unmarkedImagePath } from '../embed-tag-code'
import { withoutNativeBoardNodes } from '../native-board-nodes'
import { svgMarkupOfDataUri } from '../readable-svg-image'
import { escapeLiteralPercent, fileUriToFilesystemPath } from '../../file-links/file-uri-path'
import { extractFrontMatter } from '../../markdown/markdown-front-matter'
import { escapeXml } from './board-svg-markup'
import { readFeishuBoardFile } from './feishu-board-file'
import type { FeishuBoardCopy } from './feishu-board-nodes'
import { markdownForFeishu } from './markdown-for-feishu'
import { editMarkdown, readMarkdownDocument, type MarkdownPart } from './markdown-parts'

/** The files beside a document, by the path it writes. */
export type FilesBesideMarkdown = {
  /** Null when there is no such file. */
  readText(path: string): string | null
  /** Why Feishu cannot take a file as an image; null when it can. */
  imageProblem(path: string): string | null
}

export type FeishuUploadFile = { path: string } & (
  | { kind: 'copy'; of: string }
  | { kind: 'page'; text: string }
  | { kind: 'image'; base64: string }
)

/** What to draw on a new whiteboard. */
export type FeishuBoardContent =
  | { kind: 'blank' }
  | { kind: 'code'; language: string; code: string }
  | { kind: 'native'; board: FeishuBoardCopy }
  /** What is on another one in Feishu. */
  | { kind: 'copy'; token: string }

/** What to give Feishu's command line, from a folder that holds `files`, to make a document. */
export type FeishuUpload = {
  title: string | null
  content: string
  files: FeishuUploadFile[]
  /** The whiteboards of `content` in order, all blank: Feishu leaves out one it cannot draw on. */
  boards: (FeishuBoardContent & { label: string })[]
  /** What the document shows that was not found, or that Feishu has no place for. */
  left: string[]
}

const REMOTE = /^(?:https?:)?\/\//i
const DATA = /^data:(?:image\/)?([\w.+-]*)/i
const BASE64 = /^[^,]*;base64,(.+)$/is
const TOKEN = /^\w{20,}$/
const TAKEN_IMAGE = /^(?:png|jpe?g|gif|webp|bmp|tiff?)$/i
const LARGEST_PAGE_BYTES = 500 * 1024
const MISSING = 'there is no such file'
const BLANK_BOARD = '<whiteboard type="blank"></whiteboard>'
const IMAGE_ATTRIBUTES = ['width', 'height', 'align', 'caption', 'name', 'scale']

function decodeAddress(address: string): string {
  try {
    return decodeURIComponent(escapeLiteralPercent(address))
  } catch {
    return address
  }
}

const besideDocument = (path: string): string => unmarkedImagePath(path).replace(/^(?:\.\/)+/, '')

function pathOfAddress(address: string): string {
  if (/^file:/i.test(address) && URL.canParse(address)) {
    return fileUriToFilesystemPath(new URL(address)) ?? address
  }
  return decodeAddress(besideDocument(address).replace(/[?#].*$/, ''))
}

/** Null when it is not YAML. */
function readFields(frontMatter: string): Record<string, unknown> | null {
  try {
    const fields: unknown = parse(frontMatter.replace(/^\uFEFF?---|---\s*$/g, ''))
    return typeof fields === 'object' ? { ...fields } : null
  } catch {
    return null
  }
}

/** Feishu takes neither spaces nor the marks of its own tags in the path of a file. */
const plainName = (path: string): string =>
  (path.split(/[\\/]/).at(-1) ?? '').replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(-80) || 'file'

const labelOf = (kind: string, order: number, path: string): string =>
  `${kind} ${order}${path && ` (${path})`}`

/** Markdown in the form Feishu takes: it knows no `html-box` fence, and draws no .svg image. */
export function markdownToFeishuDocument(
  markdown: string,
  beside: FilesBesideMarkdown,
  givenTitle: string | null = null
): FeishuUpload {
  const frontMatter = extractFrontMatter(markdown)
  const source = (frontMatter?.body ?? markdown).replace(/^\uFEFF/, '')
  const fields = readFields(frontMatter?.raw ?? '')
  const { title: written, ...otherFields } = fields ?? {}
  const isWritten = typeof written === 'string' || typeof written === 'number'
  const named = givenTitle ?? (isWritten ? String(written).trim() : '')
  const { heading, parts } = readMarkdownDocument(source)
  const upload: FeishuUpload = {
    title: named || heading?.text || null,
    content: '',
    files: [],
    boards: [],
    left: []
  }
  const place = (name: string, file: DistributiveOmit<FeishuUploadFile, 'path'>): string => {
    const path = `files/${upload.files.length + 1}/${plainName(name)}`
    upload.files.push({ path, ...file })
    return `@./${path}`
  }
  const leave = (what: string, why: string, text = ''): string => {
    upload.left.push(`${what}: ${why}`)
    return text.replace(/[\\`*_[\]$~<]/g, '\\$&')
  }
  let pages = 0
  const page = (path: string, html: string): string => {
    pages += 1
    return new TextEncoder().encode(html).length > LARGEST_PAGE_BYTES
      ? leave(labelOf('web page', pages, path), 'Feishu takes web pages of up to 500 KB')
      : `<html5-block path="${place(path || 'page.html', { kind: 'page', text: html })}"></html5-block>`
  }
  const board = (path: string, content: FeishuBoardContent): string => {
    upload.boards.push({ ...content, label: labelOf('whiteboard', upload.boards.length + 1, path) })
    return BLANK_BOARD
  }
  const drawing = (path: string, svg: string): string => {
    const native = readFeishuBoardFile(svg)
    if (native?.nodes.length) {
      return board(path, { kind: 'native', board: { ...native, svg } })
    }
    const written = board(path, {
      kind: 'code',
      language: 'svg',
      code: withoutNativeBoardNodes(svg)
    })
    if (native) {
      leave(upload.boards.at(-1)?.label ?? path, 'redrawn from its picture: its nodes are damaged')
    }
    return written
  }

  /** Null for an image Feishu can take as it is written. */
  function image(address: string, alt: string, tag: (path: string) => string): string | null {
    const type = DATA.exec(address)?.[1].toLowerCase()
    if (type !== undefined) {
      const svg = svgMarkupOfDataUri(address)
      if (svg !== null) {
        return drawing('', svg)
      }
      const base64 = BASE64.exec(address)?.[1]
      const isTaken = TAKEN_IMAGE.test(type)
      return isTaken && base64
        ? tag(place(`image.${type}`, { kind: 'image', base64 }))
        : leave(
            alt || 'image',
            isTaken || type === 'svg+xml' ? 'it is damaged' : `Feishu takes no ${type} images`,
            alt
          )
    }
    if (REMOTE.test(address) || TOKEN.test(address)) {
      return null
    }
    const path = pathOfAddress(address)
    if (/\.svg$/i.test(path)) {
      const svg = beside.readText(path)
      return svg === null ? leave(path, MISSING, alt) : drawing(path, svg)
    }
    const problem = beside.imageProblem(path)
    return problem ? leave(path, problem, alt) : tag(place(path, { kind: 'copy', of: path }))
  }

  function htmlImage(attributes: ReadonlyMap<string, string>): string | null {
    const address = attributes.get('src') ?? ''
    const write = (name: string, value: string): string => {
      const kept = IMAGE_ATTRIBUTES.flatMap((key) => {
        const given = attributes.get(key) ?? (key === 'caption' ? attributes.get('alt') : undefined)
        const known = key === 'width' || key === 'height' ? /^\d+/.exec(given ?? '')?.[0] : given
        return known ? [` ${key}="${escapeXml(known)}"`] : []
      })
      return `<img ${name}="${escapeXml(value)}"${kept.join('')}/>`
    }
    return address === '' || attributes.has('path') || attributes.has('href')
      ? null
      : REMOTE.test(address)
        ? write('href', address)
        : image(address, attributes.get('alt') ?? '', (path) => write('path', path))
  }

  function tagged(tag: MarkdownEmbedTag, written: string): string | null {
    const { name, attributes, content } = tag
    const { language, value } = markdownEmbedTagCode(tag, written)
    const fileLanguage = languageOfEmbedFile(language)
    const path = fileLanguage === null ? '' : besideDocument(value)
    // All of it is the name of a file, unless only the one it would name as a link is there.
    const text = path
      ? (beside.readText(path) ?? beside.readText(decodeAddress(path)))
      : content.trim()
        ? value
        : null
    if (path && text === null) {
      return leave(path, MISSING)
    }
    if (name === 'html5-block') {
      return text === null ? leave(name, 'it names no file') : page(path, text)
    }
    if (text === null) {
      const token = attributes.get('token') ?? attributes.get('src')
      return board('', token ? { kind: 'copy', token } : { kind: 'blank' })
    }
    return /^\s*</.test(text)
      ? drawing(path, text)
      : board(path, { kind: 'code', language: fileLanguage ?? language, code: text })
  }

  function rewrite(part: MarkdownPart): string | null {
    const written = source.slice(part.start, part.end)
    switch (part.kind) {
      case 'tag':
        return tagged(part.tag, written)
      case 'html-image':
        return htmlImage(part.attributes)
      case 'note-mark':
        // Feishu has no footnotes, and drops what they say.
        return `\\[${part.label}\\]${written.endsWith(' ') ? ' ' : ''}`
      case 'image': {
        const alt = part.alt.replace(/[\\[\]]/g, '\\$&')
        const plain = (address: string): string => `![${alt}](${address})`
        return image(part.url, part.alt, plain) ?? (part.isReference ? plain(part.url) : null)
      }
      case 'fence': {
        const language = part.language.toLowerCase()
        if (language === 'html-box') {
          return page('', part.value)
        }
        if (language === 'svg') {
          return drawing('', part.value)
        }
        // Feishu makes whiteboards of these by itself.
        return language === 'mermaid' || language === 'plantuml'
          ? board('', { kind: 'code', language, code: part.value })
          : null
      }
    }
  }

  if (!fields || Object.keys(otherFields).length > 0) {
    leave(
      'front matter',
      `Feishu shows none, ${fields ? 'so only its title is used' : 'and it is not YAML'}`
    )
  }
  const edits = parts.flatMap((part) => {
    const text = rewrite(part)
    return text === null ? [] : [{ start: part.start, end: part.end, text }]
  })
  if (heading?.text === upload.title) {
    // Feishu shows the title above the text, so only a picture in it stays.
    const pictures = parts.filter(({ kind, end }) => kind !== 'note-mark' && end <= heading.end)
    const starts = [heading.start, ...pictures.map(({ end }) => end)]
    const ends = [...pictures.map(({ start }) => start), heading.end]
    edits.push(...starts.map((start, index) => ({ start, end: ends[index], text: '' })))
  }
  upload.content = markdownForFeishu(editMarkdown(source, edits)).replace(/^(?:[ \t]*\r?\n)+/, '')
  return upload
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
