import type { Nodes, Root } from 'mdast'
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { decodeHtmlEntities } from '../../text/html-entities'
import { readStartTagAttributes } from '../../text/html-start-tag-attributes'
import { matchMarkdownEmbedTag, type MarkdownEmbedTag } from '../embed-tag'
import { remarkEmbedTags } from '../remark-embed-tags'

export type Place = { start: number; end: number }

/** What a document shows that is not its own text, with where in the source it is written. */
export type MarkdownPart = Place &
  (
    | { kind: 'tag'; tag: MarkdownEmbedTag }
    | { kind: 'fence'; language: string; value: string }
    /** `isReference` when its address is written somewhere else. */
    | { kind: 'image'; url: string; alt: string; isReference: boolean }
    | { kind: 'html-image'; attributes: ReadonlyMap<string, string> }
    | { kind: 'note-mark'; label: string }
  )

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkCjkFriendly)
  .use(remarkEmbedTags)
  .freeze()

export const parseMarkdown = (source: string): Root => parser.parse(source)

const HTML_PART =
  /<!--[\s\S]*?(?:-->|$)|<(?:html5-block|whiteboard)[\s/>]|<img\b(?:"[^"]*"|'[^']*'|[^"'>])*>/gi

/** What a start tag says of itself. */
export const readTagAttributes = (tag: string): Map<string, string> =>
  new Map(
    [...readStartTagAttributes(tag.replace(/^<[\w-]+|\/?>$/g, ''))].map(([name, value]) => [
      name,
      decodeHtmlEntities(value)
    ])
  )

export function placeOf({ position }: Nodes): Place | null {
  const start = position?.start.offset
  const end = position?.end.offset
  return start === undefined || end === undefined ? null : { start, end }
}

function htmlParts(source: string, { start, end }: Place): MarkdownPart[] {
  const found: MarkdownPart[] = []
  const pattern = new RegExp(HTML_PART)
  pattern.lastIndex = start
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    const at = match.index
    if (at >= end) {
      break
    }
    if (match[0].toLowerCase().startsWith('<img')) {
      const attributes = readTagAttributes(match[0])
      found.push({ kind: 'html-image', attributes, start: at, end: at + match[0].length })
      continue
    }
    const tag = match[0].startsWith('<!--') ? null : matchMarkdownEmbedTag(source, at)
    if (tag) {
      found.push({ kind: 'tag', tag, start: at, end: tag.end })
      pattern.lastIndex = tag.end
    }
  }
  return found
}

/** Where the references of a document lead. */
export function readDefinitions(root: Root): Map<string, string> {
  const addresses = new Map<string, string>()
  const visit = (node: Nodes): void => {
    if (node.type === 'definition' && !addresses.has(node.identifier)) {
      addresses.set(node.identifier, node.url)
    } else if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  visit(root)
  return addresses
}

function textOf(node: Nodes): string {
  if ('children' in node) {
    return node.children.map(textOf).join('')
  }
  return 'value' in node && node.type !== 'html' ? node.value : ''
}

/** The heading a document starts with when no other is as large, which Feishu takes for its title. */
function readTitleHeading({ children }: Root): (Place & { text: string }) | null {
  const [heading, other] = children.filter((node) => node.type === 'heading' && node.depth === 1)
  const place = heading && !other && heading === children[0] ? placeOf(heading) : null
  return place && { ...place, text: textOf(heading).trim() }
}

export type MarkdownDocument = {
  heading: ReturnType<typeof readTitleHeading>
  /** Each image, page, drawing and footnote, and nothing of what is written as code. */
  parts: MarkdownPart[]
}

export function readMarkdownDocument(source: string): MarkdownDocument {
  const root = parseMarkdown(source)
  const addresses = readDefinitions(root)
  const parts: MarkdownPart[] = []

  function visit(node: Nodes): void {
    const place = placeOf(node)
    if (!place) {
      return
    }
    if (node.type === 'code') {
      const tag = matchMarkdownEmbedTag(source, place.start)
      parts.push(
        tag
          ? { kind: 'tag', tag, start: place.start, end: tag.end }
          : { kind: 'fence', language: node.lang ?? '', value: node.value, ...place }
      )
    } else if (node.type === 'html') {
      parts.push(...htmlParts(source, place))
    } else if (node.type === 'image' || node.type === 'imageReference') {
      const isReference = node.type === 'imageReference'
      const url = isReference ? addresses.get(node.identifier) : node.url
      if (url !== undefined) {
        parts.push({ kind: 'image', url, alt: node.alt ?? '', isReference, ...place })
      }
    } else if (node.type === 'footnoteReference') {
      parts.push({ kind: 'note-mark', label: node.label ?? node.identifier, ...place })
    } else if ('children' in node) {
      if (node.type === 'footnoteDefinition') {
        const text = node.children[0] ? placeOf(node.children[0])?.start : undefined
        parts.push({
          kind: 'note-mark',
          label: node.label ?? node.identifier,
          start: place.start,
          end: text ?? place.end
        })
      }
      node.children.forEach(visit)
    }
  }

  visit(root)
  return { heading: readTitleHeading(root), parts: parts.toSorted((a, b) => a.start - b.start) }
}

export type MarkdownEdit = Place & { text: string }

/** `source` with every edit made; one that starts inside another is left out. */
export function editMarkdown(source: string, edits: readonly MarkdownEdit[]): string {
  let result = ''
  let copied = 0
  for (const { start, end, text } of edits.toSorted((a, b) => a.start - b.start)) {
    if (start >= copied) {
      result += source.slice(copied, start) + text
      copied = end
    }
  }
  return result + source.slice(copied)
}
