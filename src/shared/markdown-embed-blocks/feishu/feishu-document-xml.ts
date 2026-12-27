import { decodeHtmlEntities } from '../../text/html-entities'
import { escapeXml, escapeXmlText } from './board-svg-markup'

export type FeishuElement = {
  name: string
  attributes: ReadonlyMap<string, string>
  children: FeishuNode[]
}
export type FeishuNode = FeishuElement | string

const TAG = /<!--[\s\S]*?-->|<(\/?)([\w-]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g
const ATTRIBUTE = /([\w:-]+)="([^"]*)"/g

/** Reads the XML Feishu gives, the only form of a document with all of its looks. */
export function parseFeishuDocument(xml: string): FeishuNode[] {
  const nodes: FeishuNode[] = []
  const open: FeishuElement[] = []
  let read = 0
  const add = (node: FeishuNode): void => void (open.at(-1)?.children ?? nodes).push(node)
  const addText = (end: number): void => {
    if (end > read) {
      add(decodeHtmlEntities(xml.slice(read, end)))
    }
  }
  for (const match of xml.matchAll(TAG)) {
    const [written, closes, name, attributes, isEmpty] = match
    addText(match.index)
    read = match.index + written.length
    if (closes) {
      const at = open.findLastIndex((element) => element.name === name)
      open.length = at === -1 ? open.length : at
    } else if (name) {
      const pairs = Array.from(
        attributes.matchAll(ATTRIBUTE),
        ([, key, value]) => [key, decodeHtmlEntities(value)] as const
      )
      const element: FeishuElement = { name, attributes: new Map(pairs), children: [] }
      add(element)
      if (!isEmpty) {
        open.push(element)
      }
    }
  }
  addText(xml.length)
  return nodes
}

export const isFeishuElement = (node: FeishuNode): node is FeishuElement => typeof node !== 'string'

export const feishuText = (nodes: readonly FeishuNode[]): string =>
  nodes
    .map((node) =>
      isFeishuElement(node) ? (node.name === 'br' ? '\n' : feishuText(node.children)) : node
    )
    .join('')

/** The colors of a `span` as CSS, which every reader of HTML knows. */
export const feishuTextStyle = (attributes: ReadonlyMap<string, string>): string =>
  [
    ['color', 'text-color'],
    ['background-color', 'background-color']
  ]
    .flatMap(([property, name]) => {
      const value = attributes.get(name)
      return value ? [`${property}: ${value}`] : []
    })
    .join('; ')

/** `id` names a block of the document it came from. */
export const feishuOpeningTag = ({ name, attributes }: FeishuElement): string =>
  `<${name}${Array.from(attributes, ([key, value]) => (key === 'id' ? '' : ` ${key}="${escapeXml(value)}"`)).join('')}>`

/** An element Markdown has no form for, as HTML; `rewrite` gives those that are written otherwise. */
export function writeFeishuElement(
  element: FeishuElement,
  rewrite: (element: FeishuElement) => string | null
): string {
  const written = rewrite(element)
  if (written !== null) {
    return written
  }
  const { name, attributes, children } = element
  const [only] = children
  // Feishu puts the text of a cell in a paragraph, which HTML gives margins.
  const isPlainCell =
    /^t[dh]$/.test(name) &&
    children.length === 1 &&
    isFeishuElement(only) &&
    only.name === 'p' &&
    !only.attributes.has('align')
  const inside = (isPlainCell ? only.children : children)
    .map((node) =>
      isFeishuElement(node)
        ? writeFeishuElement(node, rewrite)
        : escapeXmlText(node).replace(/\n/g, ' ')
    )
    .join('')
  if (name === 'u') {
    return `<ins>${inside}</ins>`
  }
  const style = name === 'span' ? feishuTextStyle(attributes) : ''
  if (style) {
    return `<span style="${escapeXml(style)}">${inside}</span>`
  }
  const opening = feishuOpeningTag(element)
  return /^(?:br|col|hr|img)$/.test(name)
    ? opening.replace(/>$/, '/>')
    : `${opening}${inside}</${name}>`
}
