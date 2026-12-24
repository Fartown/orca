import type { Heading, Html, Nodes, Paragraph, Parents, PhrasingContent } from 'mdast'
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { hexToRgb } from '../../color/rgba-contrast'
import { decodeHtmlEntities } from '../../text/html-entities'
import { remarkEmbedTags } from '../remark-embed-tags'
import { escapeXml, escapeXmlText } from './board-svg-markup'
import { editMarkdown, type MarkdownEdit } from './markdown-parts'

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkCjkFriendly)
  .use(remarkEmbedTags)
  .freeze()

const ALIGNED = /^\s*<div\s(?:[^>]*\s)?align=["']?(left|center|right)\b[^>]*>\s*$/i
const DIV_END = /^\s*<\/div\s*>\s*$/i
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi

/** Feishu takes a color by its name or as `rgb()`. */
function readStyle(tag: string): string {
  const style = /\sstyle=(?:"([^"]*)"|'([^']*)')/i.exec(tag)
  return decodeHtmlEntities(style?.[1] ?? style?.[2] ?? '')
    .split(';')
    .flatMap((rule) => {
      const [, property, value] =
        /^\s*(color|background(?:-color)?)\s*:\s*(.+?)\s*$/i.exec(rule) ?? []
      if (!property) {
        return []
      }
      const color = /^#(?:[\da-f]{3}){1,2}$/i.test(value)
        ? `rgb(${hexToRgb(value).slice(0, 3).join(',')})`
        : value
      return [` ${/^c/i.test(property) ? 'text' : 'background'}-color="${escapeXml(color)}"`]
    })
    .join('')
}

/** HTML in the tags Feishu knows. It drops what is in a `div`, and fails on a `source` of a picture. */
const htmlForFeishu = (html: string): string =>
  html
    .replace(/<(\/?)ins\b[^>]*>/gi, '<$1u>')
    .replace(/<(\/?)(?:s|strike)(?=[\s>])[^>]*>/gi, '<$1del>')
    .replace(/<span\b[^>]*\sstyle=[^>]*>/gi, (tag) => `<span${readStyle(tag)}>`)
    .replace(/<\/?(?:div|picture)\b[^>]*>/gi, '')
    .replace(/<source\b(?![^>]*\s(?:token|path)=)[^>]*>(?:\s*<\/source>)?/gi, '')
    .replace(/<a\b[^>]*>(\s*<img\b[^>]*>\s*)<\/a>/gi, '$1')
    .replace(/(<\/(?:a|b|code|del|em|i|span|strong|u)>)([ \t]+)(?=<\w)/gi, '$1<span>$2</span>')

const isHtml = (node: Nodes | undefined, pattern: RegExp): node is Html =>
  node?.type === 'html' && pattern.test(node.value)

const isImage = (node: PhrasingContent): boolean =>
  node.type === 'image' || isHtml(node, /^<img\b/i)

/** The words of a block as XML, which is all Feishu reads in one that has an alignment. */
function toXml(node: PhrasingContent, align: string): string {
  const inside = (): string =>
    'children' in node ? node.children.map((child) => toXml(child, align)).join('') : ''
  switch (node.type) {
    case 'text':
      return escapeXmlText(node.value).replace(/\n/g, '<br/>')
    case 'break':
      return '<br/>'
    case 'strong':
      return `<b>${inside()}</b>`
    case 'emphasis':
      return `<em>${inside()}</em>`
    case 'delete':
      return `<del>${inside()}</del>`
    case 'inlineCode':
      return `<code>${escapeXmlText(node.value)}</code>`
    case 'inlineMath':
      return `<latex>${escapeXmlText(node.value)}</latex>`
    case 'link':
      return `<a href="${escapeXml(node.url)}">${inside()}</a>`
    case 'image': {
      const caption = node.alt ? ` caption="${escapeXml(node.alt)}"` : ''
      const from = node.url.startsWith('@') ? 'path' : 'href'
      return `<img ${from}="${escapeXml(node.url)}" align="${align}"${caption}/>`
    }
    case 'html':
      return withAlign(htmlForFeishu(node.value), align)
    default:
      return inside()
  }
}

const withAlign = (html: string, align: string): string =>
  html.replace(/<img\b(?![^>]*\salign=)/gi, `<img align="${align}"`)

function alignedBlock(block: Paragraph | Heading, align: string): string {
  const { children } = block
  const xml = children.map((child) => toXml(child, align)).join('')
  const isPictures = children.every(
    (child) => isImage(child) || (child.type === 'text' && !child.value.trim())
  )
  const name = block.type === 'heading' ? `h${block.depth}` : 'p'
  return isPictures ? xml.replace(/<br\/>/g, '') : `<${name} align="${align}">${xml}</${name}>`
}

/** Puts right what Feishu reads otherwise than the Markdown it is given means. */
export function markdownForFeishu(source: string): string {
  const edits: MarkdownEdit[] = []
  const replace = (node: Nodes, rewrite: (written: string) => string): void => {
    const [start, end] = [node.position?.start.offset, node.position?.end.offset]
    if (start !== undefined && end !== undefined) {
      const written = source.slice(start, end)
      const text = rewrite(written)
      if (text !== written) {
        edits.push({ start, end, text })
      }
    }
  }

  function visitText(node: Nodes, before: Nodes | undefined, after: Nodes | undefined): void {
    const isBetween = before && after && before.type !== 'break' && after.type !== 'break'
    replace(node, (written) =>
      // It drops a space that stands alone between two of anything else.
      isBetween && /^[ \t]+$/.test(written)
        ? `<span>${written}</span>`
        : written.replace(ENTITY, (entity) =>
            decodeHtmlEntities(entity).replace(/[\\`*_[\]$~<]/g, '\\$&')
          )
    )
  }

  /** A star beside a letter ends nothing for it when there is a mark on its other side. */
  function visitEmphasis(node: Nodes, before: Nodes | undefined, after: Nodes | undefined): void {
    const [start, end] = [node.position?.start.offset, node.position?.end.offset]
    if (start === undefined || end === undefined) {
      return
    }
    const isStuck = (outside: Nodes | undefined, beside: string, inside: string): boolean =>
      outside !== undefined && /[\p{L}\p{N}]/u.test(beside) && /[\p{P}\p{S}]/u.test(inside)
    if (
      isStuck(before, source[start - 1], source[start + 1]) ||
      isStuck(after, source[end], source[end - 2])
    ) {
      edits.push({ start, end: start + 1, text: '<em>' }, { start: end - 1, end, text: '</em>' })
    }
  }

  function visitChildren(parent: Parents): void {
    const children: readonly Nodes[] = parent.children
    for (let index = 0; index < children.length; index += 1) {
      const node = children[index]
      const align = node.type === 'html' ? ALIGNED.exec(node.value)?.[1].toLowerCase() : undefined
      const last = align
        ? children.findIndex((other, at) => at > index && isHtml(other, DIV_END))
        : -1
      if (align && last !== -1) {
        for (const block of children.slice(index + 1, last)) {
          if (block.type === 'paragraph' || block.type === 'heading') {
            replace(block, () => alignedBlock(block, align))
          } else if (block.type === 'html') {
            replace(block, (html) => withAlign(htmlForFeishu(html), align))
          } else {
            visit(block)
          }
        }
        replace(node, () => '')
        replace(children[last], () => '')
        index = last
      } else {
        visit(node, children[index - 1], children[index + 1])
      }
    }
  }

  function visit(node: Nodes, before?: Nodes, after?: Nodes): void {
    if (node.type === 'text') {
      visitText(node, before, after)
    } else if (node.type === 'html') {
      const isAroundImage =
        (/^<a\b/i.test(node.value) && isHtml(after, /^<img\b/i)) ||
        (/^<\/a\b/i.test(node.value) && isHtml(before, /^<img\b/i))
      replace(node, (html) => (isAroundImage ? '' : htmlForFeishu(html)))
    } else if ('children' in node) {
      if (node.type === 'emphasis') {
        visitEmphasis(node, before, after)
      }
      visitChildren(node)
    }
  }

  visit(parser.parse(source))
  return editMarkdown(source, edits)
}
