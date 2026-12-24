import { escapeXml } from './board-svg-markup'
import {
  feishuText,
  feishuTextStyle,
  isFeishuElement,
  type FeishuNode
} from './feishu-document-xml'

/** The outermost first. A tag goes around whole marks, so a mark never ends next to one. */
const LOOKS = ['style', 'underline', 'href', 'bold', 'italic', 'strike'] as const
type Look = (typeof LOOKS)[number]
type Run = { text: string; looks: Readonly<Partial<Record<Look, string>>> }

export type FeishuTextWriter = {
  lineBreak: string
  /** What stands among the words that is not one of them. */
  element(node: Exclude<FeishuNode, string>): string
}

const LOOK_OF: Record<string, Look> = { u: 'underline', b: 'bold', em: 'italic', del: 'strike' }

export const escapeMarkdown = (text: string): string =>
  text
    .replace(/[\\`*[\]$~]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/<(?=[A-Za-z/!?])/g, '\\<')
    .replace(/&(?=#?\w+;)/g, '&amp;')

const address = (href: string): string =>
  href
    .replace(/[\s<>\\]/g, encodeURIComponent)
    .replace(/[()]/g, (bracket) => (bracket === '(' ? '%28' : '%29'))

function inlineCode(text: string): string {
  const runs = text.match(/`+/g) ?? []
  const fence = '`'.repeat(Math.max(0, ...runs.map(({ length }) => length)) + 1)
  const space = /^[` ]|[` ]$/.test(text) ? ' ' : ''
  return `${fence}${space}${text.replace(/\n/g, ' ')}${space}${fence}`
}

function readRuns(
  nodes: readonly FeishuNode[],
  looks: Run['looks'],
  writer: FeishuTextWriter
): Run[] {
  return nodes.flatMap((node): Run[] => {
    if (!isFeishuElement(node)) {
      return [{ text: escapeMarkdown(node).replace(/\n/g, writer.lineBreak), looks }]
    }
    const { name, attributes, children } = node
    const look = LOOK_OF[name]
    if (look) {
      return readRuns(children, { ...looks, [look]: 'yes' }, writer)
    }
    switch (name) {
      case 'a':
        return readRuns(children, { ...looks, href: attributes.get('href') }, writer)
      case 'span':
        return readRuns(children, { ...looks, style: feishuTextStyle(attributes) }, writer)
      case 'code':
        return [{ text: inlineCode(feishuText(children)), looks }]
      case 'latex':
        return [{ text: `$${feishuText(children).trim()}$`, looks }]
      case 'br':
        return [{ text: writer.lineBreak, looks }]
      default:
        return [{ text: writer.element(node), looks }]
    }
  })
}

/** Marks do not work with a space inside them. */
function mark(sign: string, text: string): string {
  const [, before = '', words = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? []
  return words ? `${before}${sign}${words}${sign}${after}` : text
}

const WRITE: Record<Look, (text: string, value: string) => string> = {
  style: (text, value) => `<span style="${escapeXml(value)}">${text}</span>`,
  underline: (text) => `<ins>${text}</ins>`,
  href: (text, value) => `[${text}](${address(value)})`,
  bold: (text) => mark('**', text),
  italic: (text) => mark('*', text),
  strike: (text) => mark('~~', text)
}

function writeRuns(runs: readonly Run[], [look, ...inner]: readonly Look[]): string {
  if (!look) {
    return runs.map(({ text }) => text).join('')
  }
  let result = ''
  for (let start = 0; start < runs.length;) {
    const value = runs[start].looks[look]
    const other = runs.findIndex((run, index) => index > start && run.looks[look] !== value)
    const end = other === -1 ? runs.length : other
    const text = writeRuns(runs.slice(start, end), inner)
    result += value ? WRITE[look](text, value) : text
    start = end
  }
  return result
}

/** The words of a paragraph, heading or cell as Markdown. */
export const feishuTextToMarkdown = (
  nodes: readonly FeishuNode[],
  writer: FeishuTextWriter
): string =>
  writeRuns(readRuns(nodes, {}, writer), LOOKS)
    .trim()
    // What would make a list, a heading or a quote of a line of text.
    .replace(/^[ \t]+/gm, '')
    .replace(/^(?=(?:#{1,6}|[-+]|=+|-+)(?:\s|$)|>)/gm, '\\')
    .replace(/^(\d{1,9})(?=[.)](?:\s|$))/gm, '$1\\')
