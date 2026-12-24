import { stringify } from 'yaml'
import { escapeXml } from './board-svg-markup'
import {
  feishuOpeningTag,
  feishuText,
  isFeishuElement,
  parseFeishuDocument,
  writeFeishuElement,
  type FeishuElement,
  type FeishuNode
} from './feishu-document-xml'
import { escapeMarkdown, feishuTextToMarkdown } from './feishu-text-to-markdown'

/** What a document shows whose content is kept elsewhere. */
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

const AMONG_WORDS = /^(?:a|b|br|button|cite|code|del|em|latex|span|time|u)$/

const titleOf = (nodes: readonly FeishuNode[]): string =>
  feishuText(nodes.filter((node) => isFeishuElement(node) && node.name === 'title')).trim()

export function readFeishuResources(content: string): FeishuResources {
  const nodes = parseFeishuDocument(content)
  const [pages, boards, images] = [new Set<string>(), new Set<string>(), new Set<string>()]
  const visit = (node: FeishuNode): void => {
    if (isFeishuElement(node)) {
      const { name, attributes, children } = node
      const [list, key] =
        name === 'html5-block'
          ? [pages, 'data-ref']
          : name === 'whiteboard'
            ? [boards, 'token']
            : [images, name === 'img' ? 'src' : '']
      const value = attributes.get(key)
      if (value) {
        list.add(value)
      }
      children.forEach(visit)
    }
  }
  nodes.forEach(visit)
  return { title: titleOf(nodes), pages: [...pages], boards: [...boards], images: [...images] }
}

/** An address other Markdown programs read too, with only what would end it early encoded. */
const imageAddress = (path: string): string =>
  path
    .replace(/[%\s()<>#?\\]/g, encodeURIComponent)
    .replace(/[()]/g, (bracket) => (bracket === '(' ? '%28' : '%29'))

/** Feishu puts an image in the middle unless told otherwise, and text at the left. */
function alignOf({ name, attributes }: FeishuElement): string | null {
  const align = attributes.get('align')
  return name === 'img'
    ? align === 'center'
      ? null
      : (align ?? 'left')
    : /^(?:p|h[1-6])$/.test(name) && align !== 'left'
      ? (align ?? null)
      : null
}

type Block = { text: string; kind: string; align: string | null }

class DocumentWriter {
  constructor(private readonly places: FeishuPlaces) {}

  /** The blocks of a document, or of whatever holds blocks. */
  blocks(nodes: readonly FeishuNode[]): string {
    const blocks: Block[] = []
    let words: FeishuNode[] = []
    const endWords = (): void => {
      if (feishuText(words).trim() || words.some(isFeishuElement)) {
        blocks.push({ text: this.words(words), kind: 'words', align: null })
      }
      words = []
    }
    for (const node of nodes) {
      if (!isFeishuElement(node) || AMONG_WORDS.test(node.name)) {
        words.push(node)
      } else {
        endWords()
        const text = this.block(node)
        if (text) {
          blocks.push({ text, kind: node.name, align: alignOf(node) })
        }
      }
    }
    endWords()
    let result = ''
    for (const [index, { text, kind, align }] of blocks.entries()) {
      const [before, after] = [blocks[index - 1], blocks[index + 1]]
      const isTight =
        kind === 'checkbox'
          ? /^(?:checkbox|words)$/.test(before?.kind ?? '')
          : /^[ou]l$/.test(kind) && before?.kind === 'words'
      result += index === 0 ? '' : isTight ? '\n' : '\n\n'
      result += align && before?.align !== align ? `<div align="${align}">\n\n` : ''
      result += text
      result += align && after?.align !== align ? '\n\n</div>' : ''
    }
    return result
  }

  private words(nodes: readonly FeishuNode[], lineBreak = '  \n'): string {
    return feishuTextToMarkdown(nodes, { lineBreak, element: (node) => this.html(node) })
  }

  private html(element: FeishuElement): string {
    return writeFeishuElement(element, (node) =>
      node.name === 'img'
        ? this.image(node, true)
        : /^(?:whiteboard|html5-block)$/.test(node.name)
          ? this.block(node)
          : null
    )
  }

  private block(node: FeishuElement): string {
    const { name, attributes, children } = node
    const heading = /^h([1-6])$/.exec(name)?.[1]
    if (heading) {
      return `${'#'.repeat(Number(heading))} ${this.words(children, '<br/>')}`
    }
    switch (name) {
      case 'title':
        return ''
      case 'p':
        return this.words(children)
      case 'ul':
        return children
          .filter(isFeishuElement)
          .map((item) => this.item('- ', item))
          .join('\n')
      case 'ol':
        return this.numbered(children.filter(isFeishuElement))
      case 'checkbox':
        return this.item(`- [${attributes.get('done') === 'true' ? 'x' : ' '}] `, node, 2)
      case 'blockquote':
        return this.blocks(children).replace(/^/gm, '> ').replace(/ $/gm, '')
      case 'callout':
      case 'column':
        return `${feishuOpeningTag(node)}\n\n${this.blocks(children)}\n\n</${name}>`
      case 'grid':
        return `${feishuOpeningTag(node)}\n${children
          .filter(isFeishuElement)
          .map((column) => this.block(column))
          .join('\n')}\n</grid>`
      case 'table':
        return this.table(node) ?? this.html(node)
      case 'pre':
        return this.code(attributes.get('lang') ?? '', feishuText(children))
      case 'hr':
        return '---'
      case 'img':
        return this.image(node, false)
      case 'html5-block': {
        const path = this.places.pages.get(attributes.get('data-ref') ?? '')
        const alt = attributes.get('alt')
        const label = alt ? ` alt="${escapeXml(alt)}"` : ''
        return path
          ? `<html5-block${label} path="@./${escapeXml(path)}"></html5-block>`
          : `${feishuOpeningTag(node)}</html5-block>`
      }
      case 'whiteboard': {
        const path = this.places.boards.get(attributes.get('token') ?? '')
        return path === undefined
          ? `${feishuOpeningTag(node)}</whiteboard>`
          : `<whiteboard ${path === null ? 'type="blank"' : `type="svg" path="@./${escapeXml(path)}"`}></whiteboard>`
      }
      default:
        return this.html(node)
    }
  }

  private item(marker: string, { children }: FeishuElement, indent = marker.length): string {
    const text = this.blocks(children).replace(/\n(?=[^\n])/g, `\n${' '.repeat(indent)}`)
    return `${marker}${text}`.trimEnd()
  }

  private numbered(items: readonly FeishuElement[]): string {
    let number = 0
    return items
      .map((item) => {
        number = Number.parseInt(item.attributes.get('seq') ?? '', 10) || number + 1
        return this.item(`${number}. `, item)
      })
      .join('\n')
  }

  private code(language: string, text: string): string {
    const runs = text.match(/`{3,}/g) ?? []
    const fence = '`'.repeat(Math.max(2, ...runs.map(({ length }) => length)) + 1)
    return `${fence}${language}\n${text.replace(/\n$/, '')}\n${fence}`
  }

  /** Null for a table with more in it than one kind of cell with words. */
  private table({ children }: FeishuElement): string | null {
    const rows = children
      .filter(isFeishuElement)
      .flatMap((part) => (part.name === 'tr' ? [part] : part.children.filter(isFeishuElement)))
      .filter(({ name }) => name === 'tr')
      .map((row) => row.children.filter(isFeishuElement))
    const cells = rows.map((row) =>
      row.map((cell) => {
        const lines = cell.children.map((node) =>
          isFeishuElement(node) && node.name === 'p' ? node.children : [node]
        )
        const isPlain =
          !cell.attributes.has('colspan') &&
          !cell.attributes.has('rowspan') &&
          lines.flat().every((node) => !isFeishuElement(node) || AMONG_WORDS.test(node.name))
        return isPlain
          ? lines.map((line) => this.words(line, '<br/>').replace(/\|/g, '\\|')).join('<br/>')
          : null
      })
    )
    if (!rows[0] || cells.some((row) => row.length !== rows[0].length || row.includes(null))) {
      return null
    }
    const [head, ...body] = cells.map((row) => `| ${row.join(' | ')} |`)
    return [head, `|${' --- |'.repeat(rows[0].length)}`, ...body].join('\n')
  }

  /** Markdown has no size for an image, and shows no Markdown inside HTML. */
  private image({ attributes }: FeishuElement, inHtml: boolean): string {
    const token = attributes.get('src') ?? ''
    const path = this.places.images.get(token)
    const from = path ? imageAddress(path) : `https://feishu.cn/file/${token}`
    const caption = attributes.get('caption')?.trim() ?? ''
    const scale = Number(attributes.get('scale') ?? 1)
    const width = Math.round(Number(attributes.get('width')) * scale)
    const isScaled = width > 0 && Math.abs(scale - 1) > 0.001
    if (!isScaled && !inHtml) {
      return `![${escapeMarkdown(caption)}](${from})`
    }
    const label = caption ? ` alt="${escapeXml(caption)}"` : ''
    return `<img src="${escapeXml(from)}"${label}${isScaled ? ` width="${width}"` : ''}/>`
  }
}

/** The document as a Markdown file of its own, in the form Feishu's command line also takes back. */
export function feishuDocumentToMarkdown(content: string, places: FeishuPlaces): string {
  const nodes = parseFeishuDocument(content)
  const title = titleOf(nodes)
  const hasLargeHeading = nodes.some((node) => isFeishuElement(node) && node.name === 'h1')
  const heading = !title
    ? ''
    : hasLargeHeading
      ? `---\n${stringify({ title }, { lineWidth: 0 })}---\n\n`
      : `# ${escapeMarkdown(title)}\n\n`
  return `${heading}${new DocumentWriter(places).blocks(nodes)}\n`
}
