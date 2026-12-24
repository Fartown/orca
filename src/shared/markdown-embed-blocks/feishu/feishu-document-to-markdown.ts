import { stringify } from 'yaml'
import { decodeHtmlEntities } from '../../text/html-entities'
import { escapeXml } from './board-svg-markup'
import {
  editMarkdown,
  readMarkdownParts,
  readTitleHeading,
  type MarkdownEdit
} from './markdown-parts'

/** A document as Feishu gives it as Markdown; its pages, drawings and images are kept elsewhere. */
export type FeishuResources = {
  title: string
  /** The names the document has for its web pages. */
  pages: string[]
  /** The tokens of its whiteboards and images. */
  boards: string[]
  images: string[]
}

/** The file each resource was saved to, relative to the document; what is not here stays in Feishu. */
export type FeishuPlaces = {
  pages: ReadonlyMap<string, string>
  /** Null for a whiteboard with nothing on it. */
  boards: ReadonlyMap<string, string | null>
  images: ReadonlyMap<string, string>
}

const TITLE = /^\s*<title>([\s\S]*?)<\/title>[ \t]*(?:\r?\n)*/
const IMAGE_ADDRESS = /^https?:\/\/[^/?#]+\/file\/(\w+)/
const TOKEN = /^\w{20,}$/

const imageToken = (address: string): string | null =>
  IMAGE_ADDRESS.exec(address)?.[1] ?? (TOKEN.test(address) ? address : null)

/** Feishu writes the title as the only large heading, or as a tag when the text has such a heading. */
const readTitleTag = (content: string): string | null => {
  const written = TITLE.exec(content)?.[1]
  return written === undefined ? null : decodeHtmlEntities(written).trim()
}

export function readFeishuResources(content: string): FeishuResources {
  const resources: FeishuResources = {
    title: readTitleTag(content) ?? readTitleHeading(content)?.text ?? '',
    pages: [],
    boards: [],
    images: []
  }
  const add = (list: string[], name: string | null | undefined): void => {
    if (name && !list.includes(name)) {
      list.push(name)
    }
  }
  for (const part of readMarkdownParts(content)) {
    if (part.kind === 'image') {
      add(resources.images, imageToken(part.url))
    } else if (part.kind === 'html-image') {
      add(resources.images, imageToken(part.attributes.get('src') ?? ''))
    } else if (part.kind === 'tag') {
      const isPage = part.tag.name === 'html5-block'
      add(
        isPage ? resources.pages : resources.boards,
        part.tag.attributes.get(isPage ? 'data-ref' : 'token')
      )
    }
  }
  return resources
}

/** An address other Markdown programs read too, with only what would end it early encoded. */
const imageAddress = (path: string): string =>
  path
    .replace(/[%\s()<>#?\\]/g, encodeURIComponent)
    .replace(/[()]/g, (bracket) => (bracket === '(' ? '%28' : '%29'))

/** The document as a Markdown file of its own, in the form Feishu's command line also takes back. */
export function feishuDocumentToMarkdown(content: string, places: FeishuPlaces): string {
  const edits: MarkdownEdit[] = []
  const tag = TITLE.exec(content)
  if (tag) {
    const title = readTitleTag(content)
    const text = title ? `---\n${stringify({ title }, { lineWidth: 0 })}---\n\n` : ''
    edits.push({ start: 0, end: tag[0].length, text })
  }
  for (const part of readMarkdownParts(content)) {
    const { start, end } = part
    const written = content.slice(start, end)
    if (part.kind === 'image') {
      const path = places.images.get(imageToken(part.url) ?? '')
      const address = written.lastIndexOf(part.url)
      if (path && address !== -1) {
        const from = start + address
        edits.push({ start: from, end: from + part.url.length, text: imageAddress(path) })
      }
    } else if (part.kind === 'html-image') {
      const path = places.images.get(imageToken(part.attributes.get('src') ?? '') ?? '')
      if (path) {
        const text = written
          .replace(/\ssrc="[^"]*"/, () => ` src="${escapeXml(imageAddress(path))}"`)
          .replace(/(\scaption="[^"]*?)(?:&#xA;|\s)+"/i, '$1"')
        edits.push({ start, end, text })
      }
    } else if (part.kind === 'tag') {
      const { name, attributes } = part.tag
      if (name === 'html5-block') {
        const path = places.pages.get(attributes.get('data-ref') ?? '')
        const alt = attributes.get('alt')
        const label = alt ? ` alt="${escapeXml(alt)}"` : ''
        if (path) {
          const text = `<html5-block${label} path="@./${escapeXml(path)}"></html5-block>`
          edits.push({ start, end, text })
        }
      } else {
        const path = places.boards.get(attributes.get('token') ?? '')
        if (path !== undefined) {
          const drawn = path === null ? 'type="blank"' : `type="svg" path="@./${escapeXml(path)}"`
          edits.push({ start, end, text: `<whiteboard ${drawn}></whiteboard>` })
        }
      }
    }
  }
  return editMarkdown(content, edits)
}
