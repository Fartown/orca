import type { Code, Heading, List, ListItem, Nodes, Paragraph, Table } from 'mdast'
import { matchMarkdownEmbedTag } from '../embed-tag'
import { escapeXml, escapeXmlText } from './board-svg-markup'
import { asFeishuBlock, htmlForFeishu } from './feishu-html'
import { freePictures, holdsPictureTag, splitAtPictures } from './free-pictures'

const MARKS: Partial<Record<string, string>> = {
  strong: 'b',
  emphasis: 'em',
  delete: 'del',
  inlineCode: 'code',
  inlineMath: 'latex'
}
/** Without an alignment Feishu takes a paragraph in a list for more of the item's own words. */
const NEXT_PARAGRAPH = '<p align="left">'

/** Feishu drops a whiteboard or a page from a task unless it is in a paragraph. */
const inTask = (xml: string): string =>
  /^<(?:whiteboard|html5-block)\b/.test(xml) ? `${NEXT_PARAGRAPH}${xml}</p>` : xml

/** Whether there is a picture, page or whiteboard among words; code there is a tag of one. */
const holdsPicture = (node: Nodes): boolean =>
  node.type === 'image' ||
  node.type === 'code' ||
  (node.type === 'html' && holdsPictureTag(node.value)) ||
  ('children' in node && node.children.some(holdsPicture))

export const withAlign = (html: string, align: string): string =>
  align ? html.replace(/<(?:img|p|h[1-6])\b(?![^>]*\salign=)/gi, `$& align="${align}"`) : html

const isPictureOrBlank = (node: Nodes): boolean =>
  node.type === 'image' ||
  node.type === 'code' ||
  node.type === 'break' ||
  (node.type === 'text' && node.value.trim() === '') ||
  (node.type === 'html' && /^<img\b/i.test(node.value))

/** Whether Feishu would lose a part of a block that is given to it as Markdown. */
export function needsXml(node: Nodes): boolean {
  if (node.type === 'list') {
    // It also runs the paragraphs of an item together.
    return node.children.some(({ children }) =>
      children.some((child, index) => (index > 0 && child.type === 'paragraph') || needsXml(child))
    )
  }
  if (node.type === 'table') {
    return node.children.some(({ children }) => children.some(needsXml))
  }
  return node.type === 'paragraph' || node.type === 'tableCell'
    ? holdsPicture(node) && !node.children.every(isPictureOrBlank)
    : node.type === 'heading' && holdsPicture(node)
}

/** Parts of a Markdown document as the XML that Feishu keeps all of. */
export class FeishuXml {
  constructor(
    private readonly source: string,
    private readonly addresses: ReadonlyMap<string, string>
  ) {}

  /** The tag that stands for a mark or a link, and its name. */
  private markOf(node: Nodes): [opening: string, name: string] | null {
    const address =
      node.type === 'link'
        ? node.url
        : node.type === 'linkReference'
          ? this.addresses.get(node.identifier)
          : undefined
    if (address !== undefined) {
      return [`<a href="${escapeXml(address)}">`, 'a']
    }
    const name = MARKS[node.type]
    return name ? [`<${name}>`, name] : null
  }

  private words(nodes: readonly Nodes[], align = ''): string {
    return nodes.map((node) => this.word(node, align)).join('')
  }

  private word(node: Nodes, align: string): string {
    if (node.type === 'break') {
      return '<br/>'
    }
    if (node.type === 'code') {
      return this.written(node)
    }
    if (node.type === 'html') {
      return withAlign(htmlForFeishu(node.value), align)
    }
    if (node.type === 'image') {
      const caption = node.alt ? ` caption="${escapeXml(node.alt)}"` : ''
      const from = node.url.startsWith('@') ? 'path' : 'href'
      return withAlign(`<img ${from}="${escapeXml(node.url)}"${caption}/>`, align)
    }
    if (node.type === 'text') {
      return escapeXmlText(node.value).replace(/\n/g, '<br/>')
    }
    const inside =
      'children' in node
        ? this.words(node.children, align)
        : 'value' in node
          ? escapeXmlText(node.value)
          : ''
    const [opening, name] = this.markOf(node) ?? []
    return opening ? `${opening}${inside}</${name}>` : inside
  }

  private written({ position }: Nodes): string {
    return this.source.slice(position?.start.offset, position?.end.offset)
  }

  /** A block on one line. */
  line(node: Nodes, align = ''): string {
    const isAligned = node.type === 'paragraph' || node.type === 'heading'
    return asFeishuBlock(isAligned ? this.aligned(node, align) : this.block(node))
  }

  private aligned(block: Paragraph | Heading, align: string): string {
    const name = block.type === 'heading' ? `h${block.depth}` : 'p'
    const opening = align ? `<${name} align="${align}">` : `<${name}>`
    return freePictures(`${opening}${this.words(block.children, align)}</${name}>`)
  }

  private list({ ordered, start, children }: List): string {
    const name = ordered ? 'ol' : 'ul'
    const seq = ordered && start && start !== 1 ? ` seq="${start}"` : ''
    const items = children.map((item, index) => {
      const parts = this.item(item)
      return typeof item.checked === 'boolean'
        ? `<checkbox done="${item.checked}">${parts.map(inTask).join('')}</checkbox>`
        : `<${name}><li${index === 0 ? seq : ''}>${parts.join('')}</li></${name}>`
    })
    return items.join('').replaceAll(`</li></${name}><${name}><li>`, '</li><li>')
  }

  /** The words of an item and then everything else in it, each on its own. */
  private item({ children }: ListItem): string[] {
    const [first, ...others] = children
    if (first?.type !== 'paragraph') {
      return children.map((node) => this.block(node))
    }
    const parts = splitAtPictures(freePictures(this.words(first.children)))
    const own = parts.findIndex(({ isPicture }) => !isPicture)
    return [
      parts[own]?.xml ?? '',
      ...parts.flatMap(({ isPicture, xml }, index) =>
        index === own ? [] : [isPicture ? xml : `${NEXT_PARAGRAPH}${xml}</p>`]
      ),
      ...others.map((node) => this.block(node))
    ]
  }

  private blocks(nodes: readonly Nodes[]): string {
    return nodes.map((node) => this.block(node)).join('')
  }

  private block(node: Nodes): string {
    if (node.type === 'paragraph') {
      return freePictures(`${NEXT_PARAGRAPH}${this.words(node.children)}</p>`)
    }
    if (node.type === 'heading') {
      return this.aligned(node, '')
    }
    if (node.type === 'list') {
      return this.list(node)
    }
    if (node.type === 'blockquote') {
      return `<blockquote>${this.blocks(node.children)}</blockquote>`
    }
    if (node.type === 'table') {
      return this.table(node)
    }
    if (node.type === 'thematicBreak') {
      return '<hr/>'
    }
    if (node.type === 'math') {
      return `${NEXT_PARAGRAPH}<latex>${escapeXmlText(node.value.replace(/\s+/g, ' '))}</latex></p>`
    }
    if (node.type === 'html') {
      return freePictures(htmlForFeishu(node.value))
        .replace(/>\s*\n\s*</g, '><')
        .replace(/\n/g, /^<pre\b/i.test(node.value) ? '<br/>' : ' ')
    }
    if (node.type === 'code') {
      return this.code(node)
    }
    return 'children' in node ? this.blocks(node.children) : ''
  }

  private code(node: Code): string {
    if (matchMarkdownEmbedTag(this.source, node.position?.start.offset ?? 0)) {
      return this.written(node)
    }
    const language = node.lang ? ` lang="${escapeXml(node.lang)}"` : ''
    return `<pre${language}><code>${escapeXmlText(node.value).replace(/\n/g, '<br/>')}</code></pre>`
  }

  private table({ align, children: [head, ...rows] }: Table): string {
    const write = (row: Table['children'][number] | undefined, name: string): string => {
      const cells = (row?.children ?? []).map((cell, index) => {
        const side = align?.[index] ?? ''
        const opening = side ? `<p align="${side}">` : '<p>'
        return `<${name}>${freePictures(`${opening}${this.words(cell.children, side)}</p>`)}</${name}>`
      })
      return `<tr>${cells.join('')}</tr>`
    }
    const body = rows.map((row) => write(row, 'td')).join('')
    return `<table><thead>${write(head, 'th')}</thead><tbody>${body}</tbody></table>`
  }
}
