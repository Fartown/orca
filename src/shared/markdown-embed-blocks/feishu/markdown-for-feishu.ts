import type { Html, Nodes, Parents } from 'mdast'
import { decodeHtmlEntities } from '../../text/html-entities'
import { asFeishuBlock, htmlForFeishu } from './feishu-html'
import { FeishuXml, needsXml, withAlign } from './feishu-xml'
import {
  editMarkdown,
  parseMarkdown,
  placeOf,
  readDefinitions,
  type MarkdownEdit
} from './markdown-parts'
import { freePictures, startsWithPicture } from './free-pictures'

const ALIGNED = /^\s*<div\s(?:[^>]*\s)?align=["']?(left|center|right)\b[^>]*>\s*$/i
const DIV_END = /^\s*<\/div\s*>\s*$/i
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi

const isHtml = (node: Nodes | undefined, pattern: RegExp): node is Html =>
  node?.type === 'html' && pattern.test(node.value)

/** HTML goes on starting a block when a picture was taken out of it to stand first. */
function writeHtml(html: string): string {
  const written = freePictures(htmlForFeishu(html))
  return startsWithPicture(written) && !startsWithPicture(html) ? asFeishuBlock(written) : written
}

/** Puts right what Feishu reads otherwise than the Markdown it is given means. */
export function markdownForFeishu(source: string): string {
  const root = parseMarkdown(source)
  const addresses = readDefinitions(root)
  const xml = new FeishuXml(source, addresses)
  const edits: MarkdownEdit[] = []
  /** Those of references that stand in what becomes XML; links anywhere else may need them. */
  const definitions: string[] = []
  const write = (start: number, end: number, text: string): void => {
    if (source.slice(start, end) !== text) {
      edits.push({ start, end, text })
    }
  }
  const replace = (node: Nodes, rewrite: (written: string) => string): void => {
    const place = placeOf(node)
    if (place) {
      write(place.start, place.end, rewrite(source.slice(place.start, place.end)))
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
    const place = placeOf(node)
    if (!place) {
      return
    }
    const { start, end } = place
    const isStuck = (outside: Nodes | undefined, beside: string, inside: string): boolean =>
      outside !== undefined && /[\p{L}\p{N}]/u.test(beside) && /[\p{P}\p{S}]/u.test(inside)
    if (
      isStuck(before, source[start - 1], source[start + 1]) ||
      isStuck(after, source[end], source[end - 2])
    ) {
      write(start, start + 1, '<em>')
      write(end - 1, end, '</em>')
    }
  }

  function keepDefinitions(node: Nodes): void {
    if (node.type === 'definition' && addresses.get(node.identifier) === node.url) {
      const { start, end } = node.position ?? {}
      const written = source.slice(start?.offset, end?.offset)
      definitions.push(`${written.replace(/\s*\n[\s>]*/g, ' ')}\n\n`)
    } else if ('children' in node) {
      node.children.forEach(keepDefinitions)
    }
  }

  /** HTML goes on until a blank line. */
  function writeXml(node: Nodes, next: Nodes | undefined, align?: string): void {
    keepDefinitions(node)
    replace(node, () => xml.line(node, align))
    const [end, start] = [placeOf(node)?.end, next && placeOf(next)?.start]
    if (
      end !== undefined &&
      start !== undefined &&
      source.slice(end, start).split('\n').length === 2
    ) {
      write(start, start, `\n${source.slice(source.lastIndexOf('\n', start - 1) + 1, start)}`)
    }
  }

  function visitChildren(parent: Parents): void {
    const children: readonly Nodes[] = parent.children
    /** What the blocks up to `last` are aligned to. */
    let align: string | undefined
    let last = -1
    for (const [index, node] of children.entries()) {
      const next = children[index + 1]
      if (index === last) {
        replace(node, () => '')
        align = undefined
      } else if (align && (node.type === 'paragraph' || node.type === 'heading')) {
        writeXml(node, next, align)
      } else if (align && node.type === 'html') {
        const side = align
        replace(node, (html) => withAlign(writeHtml(html), side))
      } else if (needsXml(node)) {
        writeXml(node, next)
      } else {
        const side = isHtml(node, ALIGNED) && ALIGNED.exec(node.value)?.[1].toLowerCase()
        const end = side
          ? children.findIndex((other, at) => at > index && isHtml(other, DIV_END))
          : -1
        if (side && end !== -1) {
          replace(node, () => '')
          align = side
          last = end
        } else {
          visit(node, children[index - 1], next)
        }
      }
    }
  }

  function visit(node: Nodes, before?: Nodes, after?: Nodes): void {
    if (node.type === 'text') {
      visitText(node, before, after)
    } else if (node.type === 'html') {
      replace(node, writeHtml)
    } else if ('children' in node) {
      if (node.type === 'emphasis') {
        visitEmphasis(node, before, after)
      }
      visitChildren(node)
    }
  }

  visit(root)
  return definitions.join('') + editMarkdown(source, edits)
}
