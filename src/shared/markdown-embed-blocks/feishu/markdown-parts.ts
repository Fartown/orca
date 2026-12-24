import type { Definition, Html, Image, Nodes, Paragraph, PhrasingContent } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { decodeHtmlEntities } from '../../text/html-entities'
import { matchMarkdownEmbedTag, type MarkdownEmbedTag } from '../embed-tag'
import { remarkEmbedTags } from '../remark-embed-tags'

type Place = { start: number; end: number }

/** What a document shows that is not its own text, with where in the source it is written. */
export type MarkdownPart = Place &
  (
    | { kind: 'tag'; tag: MarkdownEmbedTag }
    | { kind: 'fence'; language: string; value: string }
    /** `alone` when no text shares its paragraph. */
    | { kind: 'image'; url: string; alt: string; alone: boolean }
    | { kind: 'html-image'; attributes: ReadonlyMap<string, string>; alone: boolean }
    | { kind: 'note-mark'; label: string }
  )

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkEmbedTags)
  .freeze()

const HTML_PART =
  /<!--[\s\S]*?(?:-->|$)|<(?:html5-block|whiteboard)[\s/>]|<img\b(?:"[^"]*"|'[^']*'|[^"'>])*>/gi
const ATTRIBUTE = /([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+?)(?=\s|\/?>))/g

function readAttributes(tag: string): Map<string, string> {
  return new Map(
    Array.from(tag.matchAll(ATTRIBUTE), ([, name, double, single, bare]) => [
      name.toLowerCase(),
      decodeHtmlEntities(double ?? single ?? bare ?? '')
    ])
  )
}

function placeOf({ position }: Nodes): Place | null {
  const start = position?.start.offset
  const end = position?.end.offset
  return start === undefined || end === undefined ? null : { start, end }
}

function htmlParts(source: string, node: Html, { start, end }: Place): MarkdownPart[] {
  const found: MarkdownPart[] = []
  const pattern = new RegExp(HTML_PART)
  pattern.lastIndex = start
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    const at = match.index
    if (at >= end) {
      break
    }
    if (match[0].toLowerCase().startsWith('<img')) {
      const attributes = readAttributes(match[0])
      const alone = node.value.trim() === match[0]
      found.push({ kind: 'html-image', attributes, alone, start: at, end: at + match[0].length })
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

const isBlank = (node: PhrasingContent): boolean =>
  node.type === 'break' || (node.type === 'text' && node.value.trim() === '')

const isPicture = (node: PhrasingContent): boolean =>
  node.type === 'image' ||
  node.type === 'imageReference' ||
  (node.type === 'link' && node.children.some(isPicture) && node.children.every(standsForNoText))

const standsForNoText = (node: PhrasingContent): boolean => isBlank(node) || isPicture(node)

/** Reads what each image, page, drawing and footnote of a document is, leaving code alone. */
export function readMarkdownParts(source: string): MarkdownPart[] {
  const parts: MarkdownPart[] = []
  const definitions = new Map<string, Definition>()
  const references: { identifier: string; alt: string; place: Place; alone: boolean }[] = []

  const readImage = (node: Pick<Image, 'url' | 'alt'>, place: Place, alone: boolean): void => {
    parts.push({ kind: 'image', url: node.url, alt: node.alt ?? '', alone, ...place })
  }
  const visit = (node: Nodes, paragraph: Paragraph | null, linked: Place | null): void => {
    const own = placeOf(node)
    if (!own) {
      return
    }
    const place = linked ?? own
    const alone = paragraph?.children.every(standsForNoText) ?? false
    if (node.type === 'code') {
      const tag = matchMarkdownEmbedTag(source, own.start)
      parts.push(
        tag
          ? { kind: 'tag', tag, start: own.start, end: tag.end }
          : { kind: 'fence', language: node.lang ?? '', value: node.value, ...own }
      )
    } else if (node.type === 'html') {
      parts.push(...htmlParts(source, node, own))
    } else if (node.type === 'image') {
      readImage(node, place, alone)
    } else if (node.type === 'imageReference') {
      references.push({ identifier: node.identifier, alt: node.alt ?? '', place, alone })
    } else if (node.type === 'definition') {
      definitions.set(node.identifier, node)
    } else if (node.type === 'footnoteReference') {
      parts.push({ kind: 'note-mark', label: node.label ?? node.identifier, ...own })
    } else if ('children' in node) {
      if (node.type === 'footnoteDefinition') {
        const text = node.children[0] ? placeOf(node.children[0])?.start : undefined
        parts.push({
          kind: 'note-mark',
          label: node.label ?? node.identifier,
          start: own.start,
          end: text ?? own.end
        })
      }
      // A link around nothing but a picture is a part of the picture.
      const around = node.type === 'link' && isPicture(node) ? own : linked
      for (const child of node.children) {
        visit(child, node.type === 'paragraph' ? node : paragraph, around)
      }
    }
  }
  visit(parser.parse(source), null, null)
  for (const { identifier, alt, place, alone } of references) {
    const url = definitions.get(identifier)?.url
    if (url !== undefined) {
      readImage({ url, alt }, place, alone)
    }
  }
  return parts.toSorted((a, b) => a.start - b.start)
}

function textOf(node: Nodes): string {
  if ('children' in node) {
    return node.children.map(textOf).join('')
  }
  return 'value' in node && node.type !== 'html' ? node.value : ''
}

/** The heading a document starts with when no other is as large, which Feishu takes for its title. */
export function readTitleHeading(source: string): (Place & { text: string }) | null {
  const { children } = parser.parse(source)
  const [heading, other] = children.filter((node) => node.type === 'heading' && node.depth === 1)
  const place = heading && !other && heading === children[0] ? placeOf(heading) : null
  return place && { ...place, text: textOf(heading).trim() }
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
