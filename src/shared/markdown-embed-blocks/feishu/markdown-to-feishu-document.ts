import { parse } from 'yaml'
import type { MarkdownEmbedTag } from '../embed-tag'
import { markdownEmbedTagCode } from '../embed-tag-code'
import { fileUriToFilesystemPath } from '../../file-links/file-uri-path'
import { extractFrontMatter } from '../../markdown/markdown-front-matter'
import { escapeXml } from './board-svg-markup'
import { readFeishuBoardFile } from './feishu-board-file'
import type { FeishuBoardCopy } from './feishu-board-nodes'
import { markdownForFeishu } from './markdown-for-feishu'
import {
  editMarkdown,
  readMarkdownParts,
  readTitleHeading,
  type MarkdownPart
} from './markdown-parts'

/** The files beside a document, by the path it writes. */
export type FilesBesideMarkdown = {
  /** Null when there is no such file. */
  readText(path: string): string | null
  /** Why Feishu cannot take a file as an image; null when it can. */
  imageProblem(path: string): string | null
}

export type FeishuUploadFile = { path: string } & (
  | { kind: 'copy'; of: string }
  | { kind: 'page' | 'drawing'; text: string }
  | { kind: 'image'; base64: string }
)

/** What to give Feishu's command line, from a folder that holds `files`, to make a document. */
export type FeishuUpload = {
  title: string | null
  content: string
  files: FeishuUploadFile[]
  /** The whiteboards the document will have, in order. Null for one Feishu draws by itself. */
  boards: (FeishuBoardCopy | null)[]
  /** What the document shows that was not found, or that Feishu has no place for. */
  left: string[]
}

const REMOTE = /^(?:https?:)?\/\//i
const DATA = /^data:image\/([\w.+-]+)(;base64)?,(.*)$/is
const TOKEN = /^\w{20,}$/
const TAKEN_IMAGE = /^(?:png|jpe?g|gif|webp|bmp|tiff?)$/i
const MISSING = 'there is no such file'
const AMONG_WORDS = 'Feishu shows a drawing only on lines of its own'
const BLANK_BOARD = '<whiteboard type="blank"></whiteboard>'
const IMAGE_ATTRIBUTES = ['width', 'height', 'align', 'caption', 'name', 'scale']

function decodeAddress(address: string): string {
  try {
    return decodeURIComponent(address)
  } catch {
    return address
  }
}

function localPath(address: string): string {
  if (/^file:/i.test(address) && URL.canParse(address)) {
    return fileUriToFilesystemPath(new URL(address)) ?? address
  }
  return decodeAddress(address.replace(/^@?(?:\.\/)*/, '').replace(/[?#].*$/, ''))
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
  const heading = readTitleHeading(source)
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
  const page = (name: string, html: string): string =>
    `<html5-block path="${place(name, { kind: 'page', text: html })}"></html5-block>`
  const drawing = (name: string, svg: string): string => {
    const board = readFeishuBoardFile(svg)
    upload.boards.push(board && { ...board, svg })
    return board
      ? BLANK_BOARD
      : `<whiteboard type="svg" path="${place(name, { kind: 'drawing', text: svg })}"></whiteboard>`
  }

  /** Null for an image Feishu can take as it is written. */
  function image(address: string, alt: string, alone: boolean, tag: (path: string) => string) {
    const data = DATA.exec(address)
    if (data) {
      const [, type, encoded, content] = data
      if (/^svg/i.test(type)) {
        const svg = encoded ? decodeBase64(content) : decodeAddress(content)
        return alone ? drawing('drawing.svg', svg) : leave(alt || 'image', AMONG_WORDS, alt)
      }
      return TAKEN_IMAGE.test(type) && encoded
        ? tag(place(`image.${type}`, { kind: 'image', base64: content }))
        : leave(alt || 'image', `Feishu takes no ${type} images`, alt)
    }
    if (REMOTE.test(address) || TOKEN.test(address)) {
      return null
    }
    const path = localPath(address)
    if (/\.svg$/i.test(path)) {
      const svg = beside.readText(path)
      return svg === null
        ? leave(path, MISSING, alt)
        : alone
          ? drawing(path, svg)
          : leave(path, AMONG_WORDS, alt)
    }
    const problem = beside.imageProblem(path)
    return problem ? leave(path, problem, alt) : tag(place(path, { kind: 'copy', of: path }))
  }

  function htmlImage(attributes: ReadonlyMap<string, string>, alone: boolean): string | null {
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
        : image(address, attributes.get('alt') ?? '', alone, (path) => write('path', path))
  }

  function tagged(tag: MarkdownEmbedTag, written: string): string | null {
    const { name, attributes } = tag
    const path = localPath(attributes.get('path') ?? '')
    const hasContent = tag.content.trim() !== ''
    if (name === 'html5-block') {
      const html = hasContent
        ? markdownEmbedTagCode(tag, written).value
        : path
          ? beside.readText(path)
          : null
      return html === null
        ? leave(path || name, path ? MISSING : 'it names no file')
        : page(path || 'page.html', html)
    }
    if (hasContent) {
      const { value } = markdownEmbedTagCode(tag, written)
      if (/^\s*</.test(value)) {
        return drawing('drawing.svg', value)
      }
      upload.boards.push(null)
      return null
    }
    if (path) {
      const text = beside.readText(path)
      if (text === null) {
        return leave(path, MISSING)
      }
      if (/^\s*</.test(text)) {
        return drawing(path, text)
      }
      upload.boards.push(null)
      const type = attributes.get('type') || 'mermaid'
      return `<whiteboard type="${escapeXml(type)}" path="${place(path, { kind: 'drawing', text })}"></whiteboard>`
    }
    const token = attributes.get('token') ?? attributes.get('src')
    upload.boards.push(token ? null : { nodes: [], images: new Map(), svg: '' })
    return token ? `<whiteboard src="${escapeXml(token)}"></whiteboard>` : BLANK_BOARD
  }

  function rewrite(part: MarkdownPart): string | null {
    const written = source.slice(part.start, part.end)
    switch (part.kind) {
      case 'tag':
        return tagged(part.tag, written)
      case 'html-image':
        return htmlImage(part.attributes, part.alone)
      case 'note-mark':
        // Feishu has no footnotes, and drops what they say.
        return `\\[${part.label}\\]${written.endsWith(' ') ? ' ' : ''}`
      case 'image': {
        const alt = part.alt.replace(/[\\[\]]/g, '\\$&')
        const plain = (address: string): string => `![${alt}](${address})`
        // It also drops an image that is a link.
        return (
          image(part.url, part.alt, part.alone, plain) ??
          (written.startsWith('!') ? null : plain(part.url))
        )
      }
      case 'fence': {
        const language = part.language.toLowerCase()
        if (language === 'html-box') {
          return page('page.html', part.value)
        }
        if (language === 'svg') {
          return drawing('drawing.svg', part.value)
        }
        if (language === 'mermaid') {
          upload.boards.push(null)
        }
        return null
      }
    }
  }

  if (!fields || Object.keys(otherFields).length > 0) {
    leave(
      'front matter',
      `Feishu shows none, ${fields ? 'so only its title is used' : 'and it is not YAML'}`
    )
  }
  const parts = readMarkdownParts(source)
  const edits = parts.flatMap((part) => {
    const text = rewrite(part)
    return text === null ? [] : [{ start: part.start, end: part.end, text }]
  })
  // Feishu shows the title above the text. A heading with an image in it stays, for the image.
  if (heading?.text === upload.title && !parts.some(({ start }) => start < heading.end)) {
    edits.push({ start: heading.start, end: heading.end, text: '' })
  }
  upload.content = markdownForFeishu(editMarkdown(source, edits)).replace(/^(?:[ \t]*\r?\n)+/, '')
  return upload
}

const decodeBase64 = (text: string): string =>
  new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s+/g, '')), (c) => c.charCodeAt(0)))

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
