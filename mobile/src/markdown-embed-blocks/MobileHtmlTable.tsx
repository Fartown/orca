import type { Blockquote, Nodes } from 'mdast'
import type { ReactNode } from 'react'
import { View, type TextStyle } from 'react-native'
import type {
  MarkdownBlockContext,
  ParagraphText
} from '../components/markdown/blocks/mobile-markdown-blocks'
import { TABLE_MEASURED_TEXT_SIZE } from '../components/markdown/blocks/mobile-markdown-table-columns'
import { MobileMarkdownTable } from '../components/markdown/blocks/MobileMarkdownTable'
import { DEFAULT_MARKDOWN_TONE } from '../components/markdown/mobile-markdown-styles'
import { spacing } from '../theme/mobile-theme'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import type { TableCell } from './html-blocks'
import { keyOf, keyOfRow } from './kept-blocks'

/** How wide a column is, padding and all, as in a table of Markdown. It grows with the text. */
const NARROWEST = 48
const WIDEST = 220
/** The size of the words in a table of Feishu, which the widths it writes are for. */
const FEISHU_TEXT_SIZE = 14
const ALL_THERE_IS = Number.POSITIVE_INFINITY

/** The room for what is as wide as the place it is in: pictures, boards, pages and callouts. */
function roomFor(node: Nodes, renderImage: MarkdownBlockContext['renderImage']): number {
  const layout = node.type === 'blockquote' ? node.data?.layout?.name : undefined
  if (node.type === 'image') {
    const { url, alt, data } = node
    // One that is not drawn is a link.
    return renderImage?.(url, alt ?? '', data?.width) == null ? 0 : (data?.width ?? ALL_THERE_IS)
  }
  if (node.type === 'code' || layout === 'callout' || layout === 'grid') {
    return ALL_THERE_IS
  }
  // The cells of a table in this one see to their own room.
  return 'children' in node && layout !== 'table'
    ? Math.max(0, ...node.children.map((child) => roomFor(child, renderImage)))
    : 0
}

type Cell = { place: TableCell; content: Blockquote }

/** A table written in HTML, in the frame of a Markdown one: its cells hold blocks, and can be merged. */
export function MobileHtmlTable({
  rows,
  widths,
  cells,
  ctx,
  children
}: {
  rows: number
  /** Of each column as written, or 0. */
  widths: readonly number[]
  cells: readonly Cell[]
  ctx: MarkdownBlockContext
  children: (content: Blockquote, ctx: MarkdownBlockContext, text: ParagraphText) => ReactNode
}) {
  const dark = useMobileColorScheme() === 'dark'
  const { styles: sheet, textScale, lineSpacing, fontFamily } = ctx
  const { borderColor, color, fontSize, lineHeight, paddingHorizontal, paddingVertical } =
    sheet.tableCell
  const size = { fontSize: fontSize * textScale, lineHeight: lineHeight * textScale * lineSpacing }
  const words: TextStyle = { ...size, color, ...(fontFamily && { fontFamily }) }
  const inner: MarkdownBlockContext = {
    ...ctx,
    // The table has its own surface, whatever it stands on.
    tone: DEFAULT_MARKDOWN_TONE,
    styles: {
      ...sheet,
      root: { ...sheet.root, gap: spacing.xs },
      paragraph: { ...sheet.paragraph, fontSize, lineHeight },
      quoteText: { ...sheet.quoteText, fontSize, lineHeight },
      list: { ...sheet.list, gap: spacing.xs }
    },
    listText: [ctx.listText, words],
    listMarker: [ctx.listMarker, size]
  }
  const lines: Cell[][] = Array.from({ length: rows }, () => [])
  cells.forEach((cell) => lines[cell.place.row]?.push(cell))
  const padding = `${paddingVertical}px ${paddingHorizontal}px`
  const aroundWords = paddingHorizontal * 2 + 1
  const [narrowest, widest] = [NARROWEST, WIDEST].map(
    (width) => (width * size.fontSize) / TABLE_MEASURED_TEXT_SIZE
  )
  const columns = widths.map((written, place) => {
    const width = (written * size.fontSize) / FEISHU_TEXT_SIZE
    return { place, width: width && Math.min(widest, Math.max(narrowest, width)) }
  })
  return (
    <MobileMarkdownTable styles={sheet}>
      <View style={sheet.table}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}>
          <colgroup>
            {columns.map(({ place, width }) => (
              <col key={place} style={{ width: width || undefined }} />
            ))}
          </colgroup>
          <tbody>
            {lines.map((line, row) => (
              <tr key={keyOfRow(line.map(({ content }) => content)) ?? `row ${row}`}>
                {line.map(({ place, content }) => {
                  const { column, rowSpan, columnSpan, isHead, fill, align } = place
                  const Tag = isHead ? 'th' : 'td'
                  const right = column + columnSpan < columns.length ? 1 : 0
                  const bottom = row + rowSpan < rows ? 1 : 0
                  const most = columns
                    .slice(column, column + columnSpan)
                    .reduce((sum, { width }) => sum + (width || widest), 0)
                  const room = Math.min(roomFor(content, ctx.renderImage), most - aroundWords)
                  return (
                    <Tag
                      key={keyOf(content) ?? column}
                      rowSpan={rowSpan}
                      colSpan={columnSpan}
                      style={{
                        boxSizing: 'border-box',
                        maxWidth: most,
                        padding,
                        borderStyle: 'solid',
                        borderColor,
                        borderWidth: `0 ${right}px ${bottom}px 0`,
                        textAlign: 'start',
                        verticalAlign: align,
                        backgroundColor: fill
                          ? dark
                            ? fill.dark
                            : fill.light
                          : isHead
                            ? sheet.tableHeader.backgroundColor
                            : undefined
                      }}
                    >
                      <View
                        style={{
                          gap: spacing.xs,
                          minWidth: Math.max(narrowest - aroundWords, room)
                        }}
                      >
                        {children(content, inner, {
                          style: isHead ? [words, { fontWeight: '700' }] : words,
                          selectable: true
                        })}
                      </View>
                    </Tag>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </View>
    </MobileMarkdownTable>
  )
}
