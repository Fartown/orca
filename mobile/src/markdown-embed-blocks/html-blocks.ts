import type { List, Parent, PhrasingContent, RootContent } from 'mdast'
import { unmarkedImagePath } from '../../../src/shared/markdown-embed-blocks/embed-tag-code'
import { calloutLook, columnShare } from '../../../src/shared/markdown-embed-blocks/layout-look'
import {
  readCellColor,
  type PageColor
} from '../../../src/shared/markdown-embed-blocks/page-colors'
import { isBlankRun, paragraphOf } from '../../../src/shared/markdown-embed-blocks/paragraph-run'
import { TEXT_COLORS } from '../../../src/shared/markdown-embed-blocks/text-colors'
import {
  inlineTagNode,
  SPAN_TAGS
} from '../components/markdown/parsing/mobile-markdown-inline-html'
import { htmlImages } from '../components/markdown/parsing/mobile-markdown-preview-html'
import type { MobileLayout } from './mobile-layout-tags'
import { MOST_COLUMNS, placeCells, type CellPlace } from './table-grid'
import { sideOf } from './text-sides'

/** How a cell of a table is drawn. */
export type TableCell = CellPlace & {
  isHead: boolean
  fill: PageColor | null
  align: 'top' | 'middle' | 'bottom'
}

/** Stands in the HTML for a block around it that is no HTML. */
const KEPT = 'kept-block'
export const BLOCKS = new Set(
  `address article aside blockquote callout center checkbox column dd details dialog div dl dt
  fieldset figcaption figure footer form grid h1 h2 h3 h4 h5 h6 header hr ${KEPT} li main nav ol p
  pre section summary table ul`.split(/\s+/)
)
/** What puts its words on the side it names. The side of a table is where the table is. */
const HAS_SIDE = /^(?:center|div|p|h[1-6]|t[dh])$/
/** Has nothing in it for a reader, or not all of it yet. */
const NOT_SHOWN = new Set(['html5-block', 'script', 'style', 'template', 'title', 'whiteboard'])
const HEADING_DEPTHS = [1, 2, 3, 4, 5, 6] as const
/** One this small is part of a line of text, where only its name can be. */
const SMALLEST_PICTURE = 33

type Kept = readonly RootContent[]

export const keptBlock = (at: number): string => `<${KEPT} at="${at}"></${KEPT}>`

const numberIn = (element: Element, name: string): number =>
  Number.parseInt(element.getAttribute(name) ?? '', 10)

function blockWith(parent: Parent & RootContent, children: readonly RootContent[]): RootContent {
  children.forEach((child) => parent.children.push(child))
  return parent
}

const laidOut = (layout: MobileLayout, children: readonly RootContent[]): RootContent =>
  blockWith({ type: 'blockquote', children: [], data: { layout } }, children)

function pictureOf(element: Element): PhrasingContent[] {
  const [image] = htmlImages(element.outerHTML, () => true)
  if (!image) {
    return []
  }
  const { src, alt, width, height } = image
  return Math.min(width ?? SMALLEST_PICTURE, height ?? SMALLEST_PICTURE) < SMALLEST_PICTURE
    ? [{ type: 'text', value: alt }]
    : [{ type: 'image', url: unmarkedImagePath(src), alt: alt || null, data: { width } }]
}

function wordsOf(node: Node): PhrasingContent[] {
  if (node.nodeType === Node.TEXT_NODE) {
    return [{ type: 'text', value: node.textContent ?? '' }]
  }
  if (!(node instanceof Element) || NOT_SHOWN.has(node.localName)) {
    return []
  }
  const tag = node.localName
  if (tag === 'br') {
    return [{ type: 'break' }]
  }
  if (tag === 'img') {
    return pictureOf(node)
  }
  const words = Array.from(node.childNodes).flatMap(wordsOf)
  const style = tag === 'span' ? (node.getAttribute('style') ?? '') : ''
  const colors = TEXT_COLORS.test(style) ? style : ''
  if (!colors && !SPAN_TAGS.has(tag)) {
    return words
  }
  const around = (inside: PhrasingContent[]): PhrasingContent =>
    inlineTagNode({ tag, href: node.getAttribute('href') ?? '', colors }, inside)
  const pictures = tag === 'a' ? words.filter(isPicture) : []
  if (pictures.length === 0) {
    return [around(words)]
  }
  const others = withoutBreaksAround(words.filter((word) => !isPicture(word)))
  return others.length > 0 ? [around(pictures), around(others)] : [around(pictures)]
}

/** What is left of a line without the breaks and spaces it starts and ends with. */
function withoutBreaksAround(words: readonly PhrasingContent[]): PhrasingContent[] {
  const says = (word: PhrasingContent): boolean => !isBlankRun([word])
  const start = words.findIndex(says)
  return start === -1 ? [] : words.slice(start, words.findLastIndex(says) + 1)
}

/** A picture, or a link around nothing else, which a document draws where a line of them stands. */
const isPicture = (node: PhrasingContent): boolean =>
  node.type === 'image' ||
  (node.type === 'link' && node.children.length > 0 && node.children.every(isPicture))

/** Any number of spaces is one in HTML, and none where a line starts. Tells whether one is last. */
function joinSpaces(words: readonly PhrasingContent[], isAfterSpace: boolean): boolean {
  return words.reduce((isAfter, node) => {
    if (node.type === 'text') {
      const value = node.value.replace(/[ \t\r\n\f]+/g, ' ')
      node.value = isAfter ? value.replace(/^ /, '') : value
      return node.value ? node.value.endsWith(' ') : isAfter
    }
    return 'children' in node ? joinSpaces(node.children, isAfter) : node.type === 'break'
  }, isAfterSpace)
}

function wordsIn(nodes: Iterable<Node>): PhrasingContent[] {
  const words = Array.from(nodes).flatMap(wordsOf)
  joinSpaces(words, true)
  return words
}

const isBlock = (node: Node): node is Element =>
  node instanceof Element && (BLOCKS.has(node.localName) || Array.from(node.children).some(isBlock))

function blocksOf(parent: Element, kept: Kept): RootContent[] {
  const blocks: RootContent[] = []
  let line: Node[] = []
  const endLine = (): void => {
    let run: PhrasingContent[] = []
    let isOfPictures = false
    const endRun = (): void => {
      blocks.push(...paragraphOf(withoutBreaksAround(run)))
      run = []
    }
    for (const word of wordsIn(line)) {
      if (!isBlankRun([word]) && isPicture(word) !== isOfPictures) {
        endRun()
        isOfPictures = !isOfPictures
      }
      run.push(word)
    }
    endRun()
    line = []
  }
  for (const node of parent.childNodes) {
    if (!isBlock(node)) {
      line.push(node)
      continue
    }
    endLine()
    const last = blocks.at(-1)
    const [block, ...more] = blockOf(node, kept)
    if (isChecklist(last) && isChecklist(block)) {
      last.children.push(...block.children)
    } else if (block) {
      blocks.push(...onItsSide(node, [block, ...more]))
    }
  }
  endLine()
  return blocks
}

const isChecklist = (block: RootContent | undefined): block is List =>
  block?.type === 'list' && typeof block.children[0]?.checked === 'boolean'

function onItsSide(element: Element, blocks: RootContent[]): RootContent[] {
  const side = HAS_SIDE.test(element.localName)
    ? sideOf(element.localName, element.getAttribute('align') ?? '')
    : null
  return side ? [laidOut({ name: 'side', side }, blocks)] : blocks
}

function listOf(element: Element, kept: Kept): List {
  const ordered = element.localName === 'ol'
  const list: List = { type: 'list', ordered, children: [] }
  let value = (numberIn(element, 'start') || 1) - 1
  for (const item of element.children) {
    // Feishu numbers an item with `seq`.
    value = numberIn(item, 'seq') || numberIn(item, 'value') || value + 1
    list.start ??= ordered ? value : undefined
    blockWith(list, [
      blockWith(
        { type: 'listItem', children: [], ...(ordered && { data: { value } }) },
        blocksOf(item, kept)
      )
    ])
  }
  return list
}

/** The rows of each part of a table, where a browser puts the header first and the footer last. */
function rowGroupsOf(table: Element): Element[][] {
  const parts = Array.from(table.children)
  const head = parts.find(({ localName }) => localName === 'thead')
  const foot = parts.find(({ localName }) => localName === 'tfoot')
  const others = parts.filter(
    (part) => /^t(?:head|body|foot)$/.test(part.localName) && part !== head && part !== foot
  )
  return [head, table, ...others, foot].map((part) =>
    Array.from(part?.children ?? []).filter(({ localName }) => localName === 'tr')
  )
}

/** How many pixels wide each column is written to be, or 0. */
function widthsOf(table: Element): number[] {
  const widths: number[] = []
  const groups = Array.from(table.children).filter(({ localName }) => localName === 'colgroup')
  for (const group of groups) {
    for (const column of group.children.length > 0 ? group.children : [group]) {
      const written = column.getAttribute('width') ?? group.getAttribute('width') ?? ''
      const [, width = 0] = /^\s*([\d.]+)(?:px)?\s*$/i.exec(written) ?? []
      const span = Math.min(numberIn(column, 'span') || 1, MOST_COLUMNS - widths.length)
      widths.push(...Array<number>(Math.max(span, 1)).fill(Number(width) || 0))
    }
  }
  return widths
}

/** Of the rows of its part of the table, a cell that covers 0 covers all that are left. */
function readCell(
  element: Element,
  rowsLeft: number
): { element: Element; rowSpan: number; columnSpan: number } {
  const [rows, columns] = [numberIn(element, 'rowspan'), numberIn(element, 'colspan')]
  const rowSpan = Math.min(rows >= 0 ? rows || rowsLeft : 1, rowsLeft)
  return { element, rowSpan, columnSpan: Math.max(columns || 1, 1) }
}

function lookOf(cell: Element | undefined): Omit<TableCell, keyof CellPlace> {
  const written = cell?.getAttribute('vertical-align') ?? cell?.getAttribute('valign')
  const align = written?.toLowerCase()
  return {
    isHead: cell?.localName === 'th',
    fill: readCellColor(cell?.getAttribute('background-color') ?? undefined),
    align: align === 'middle' || align === 'bottom' ? align : 'top'
  }
}

function tableOf(table: Element, kept: Kept): RootContent[] {
  const { rows, widths, cells } = placeCells(
    rowGroupsOf(table).flatMap((rows) =>
      rows.map((row, index) =>
        Array.from(row.children)
          .filter(({ localName }) => localName === 'td' || localName === 'th')
          .map((cell) => readCell(cell, rows.length - index))
      )
    ),
    widthsOf(table)
  )
  const title = Array.from(table.children)
    .filter(({ localName }) => localName === 'caption')
    .flatMap((caption) => blocksOf(caption, kept))
  const lines: RootContent[][] = Array.from({ length: rows }, () => [])
  for (const { cell, ...place } of cells) {
    const inside = cell ? onItsSide(cell.element, blocksOf(cell.element, kept)) : []
    lines[place.row]?.push(laidOut({ name: 'cell', ...place, ...lookOf(cell?.element) }, inside))
  }
  return cells.length === 0
    ? title
    : [
        ...title,
        laidOut(
          { name: 'table', widths },
          lines.map((line) => laidOut({ name: 'row' }, line))
        )
      ]
}

function blockOf(element: Element, kept: Kept): RootContent[] {
  const { localName: name } = element
  const inside = (): RootContent[] => blocksOf(element, kept)
  const depth = HEADING_DEPTHS.find((level) => name === `h${level}`)
  if (depth) {
    return [{ type: 'heading', depth, children: wordsIn(element.childNodes) }]
  }
  switch (name) {
    case KEPT: {
      const block = kept[numberIn(element, 'at')]
      return block ? [block] : []
    }
    case 'table':
      return tableOf(element, kept)
    case 'ul':
    case 'ol':
      return [listOf(element, kept)]
    case 'checkbox': {
      const item = { type: 'listItem', checked: element.getAttribute('done') === 'true' } as const
      return [
        blockWith({ type: 'list', children: [] }, [blockWith({ ...item, children: [] }, inside())])
      ]
    }
    case 'pre': {
      const code = element.querySelector('code')
      const language = /(?:^|\s)language-(\S+)/.exec(code?.className ?? '')?.[1]
      const value = (element.textContent ?? '').replace(/\n$/, '')
      return [{ type: 'code', lang: element.getAttribute('lang') ?? language ?? null, value }]
    }
    case 'hr':
      return [{ type: 'thematicBreak' }]
    case 'blockquote':
      return [blockWith({ type: 'blockquote', children: [] }, inside())]
    case 'callout': {
      const attributes = Array.from(
        element.attributes,
        ({ name: key, value }) => [key, value] as const
      )
      return [laidOut({ name, look: calloutLook(new Map(attributes)) }, inside())]
    }
    case 'grid': {
      const columns = Array.from(element.children)
      return columns.every(({ localName }) => localName === 'column')
        ? [
            laidOut(
              { name },
              columns.map((column) => columnOf(column, kept))
            )
          ]
        : inside()
    }
    default:
      return inside()
  }
}

function columnOf(column: Element, kept: Kept): RootContent {
  const share = columnShare(new Map([['width-ratio', column.getAttribute('width-ratio') ?? '']]))
  return laidOut({ name: 'column', share }, blocksOf(column, kept))
}

/** The blocks written in a piece of HTML, and those of `kept` where it has their places. */
export const readHtmlBlocks = (html: string, kept: Kept): RootContent[] =>
  blocksOf(new DOMParser().parseFromString(html, 'text/html').body, kept)
