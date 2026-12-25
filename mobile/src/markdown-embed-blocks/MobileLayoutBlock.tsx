import type { Blockquote, RootContent } from 'mdast'
import { cloneElement, Fragment, isValidElement, useState, type Key, type ReactNode } from 'react'
import {
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle
} from 'react-native'
import type { CalloutLook } from '../../../src/shared/markdown-embed-blocks/layout-look'
import type { PageColor } from '../../../src/shared/markdown-embed-blocks/page-colors'
import type {
  MarkdownBlockContext,
  ParagraphText
} from '../components/markdown/blocks/mobile-markdown-blocks'
import { mobileMarkdownBlockIsLiteral } from '../components/markdown/blocks/mobile-markdown-image-placement'
import { spacing } from '../theme/mobile-theme'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { CenteredCaptionsContext } from './centered-captions'
import { keyOf, withKeptKey } from './kept-blocks'
import { tonedIn } from './MobileColoredText'
import { MobileHtmlTable } from './MobileHtmlTable'

// Goes along with it because the block renderer is at its line limit.
export { keyOf }

type RenderBlock = (
  node: RootContent,
  key: number,
  ctx: MarkdownBlockContext,
  text: ParagraphText,
  depth: number
) => ReactNode

const WORDS = new Set(['paragraph', 'heading'])
/** Columns are beside each other from this width on, and below each other in a narrower place. */
const WIDTH_FOR_COLUMNS = 576

/** A callout as Feishu draws it: its icon before the first line, and everything in it to the right. */
function MobileCallout({
  look,
  ctx,
  isTall,
  children
}: {
  look: CalloutLook
  ctx: MarkdownBlockContext
  /** It takes the height there is. */
  isTall: boolean
  children: (ink: string | undefined) => ReactNode
}) {
  const dark = useMobileColorScheme() === 'dark'
  const shown = (color: PageColor | null): string | undefined =>
    color ? (dark ? color.dark : color.light) : undefined
  const { fontSize, lineHeight } = ctx.styles.paragraph
  const icon = {
    width: fontSize * ctx.textScale * 1.5,
    fontSize: fontSize * ctx.textScale * 1.25,
    lineHeight: lineHeight * ctx.textScale * ctx.lineSpacing
  }
  return (
    <View
      style={[
        styles.callout,
        isTall && styles.tall,
        {
          backgroundColor: shown(look.fill),
          borderColor: shown(look.edge) ?? 'transparent'
        }
      ]}
    >
      <Text style={[styles.icon, icon]}>{look.emoji}</Text>
      <View style={[styles.body, { gap: ctx.styles.root.gap }]}>{children(shown(look.ink))}</View>
    </View>
  )
}

function MobileColumns({
  gap,
  columns
}: {
  gap: number
  columns: readonly { key: Key; share: number; blocks: ReactNode }[]
}) {
  // Until it is measured, a grid is taken to be as wide as the page.
  const [width, setWidth] = useState(useWindowDimensions().width)
  const isRow = width >= WIDTH_FOR_COLUMNS
  return (
    <View
      style={isRow ? styles.row : { gap }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      {columns.map(({ key, share, blocks }) => (
        <View
          key={key}
          style={[styles.column, { gap }, isRow && { flexBasis: 0, flexGrow: share * 100 }]}
        >
          {blocks}
        </View>
      ))}
    </View>
  )
}

/** Aligned HTML puts words and pictures on its side; the blocks that take the whole width stay. */
function renderAligned(
  node: RootContent,
  key: number,
  ctx: MarkdownBlockContext,
  text: ParagraphText,
  depth: number,
  renderBlock: RenderBlock
): ReactNode {
  const side = node.data?.side
  if ((side !== 'center' && side !== 'right') || !WORDS.has(node.type)) {
    return renderBlock(node, key, ctx, text, depth)
  }
  const words = { textAlign: side }
  const blocks = side === 'center' ? styles.center : styles.right
  const { tone, styles: sheet } = ctx
  const aligned = {
    ...ctx,
    tone: { ...tone, heading: { ...(tone.heading ?? tone.text), ...words } },
    styles: { ...sheet, imageParagraph: { ...sheet.imageParagraph, ...styles.wide, ...blocks } }
  }
  // The only one in there: all that its key has to say is whether it is the first of the document.
  const place = Math.min(key, 1)
  const drawn = renderBlock(node, place, aligned, { ...text, style: [text.style, words] }, depth)
  const isPictures =
    'children' in node && node.children.some(({ type }) => type === 'image' || type === 'link')
  return (
    <CenteredCaptionsContext key={key} value>
      <View style={blocks}>
        {/* A row of pictures can be of more than one line, each on its side. */}
        {isPictures && side === 'right' && isValidElement<{ style?: StyleProp<ViewStyle> }>(drawn)
          ? cloneElement(drawn, { style: [drawn.props.style, styles.rightInRow] })
          : drawn}
      </View>
    </CenteredCaptionsContext>
  )
}

function layOut(
  node: RootContent,
  key: number,
  ctx: MarkdownBlockContext,
  text: ParagraphText,
  depth: number,
  renderBlock: RenderBlock,
  isTall = false
): ReactNode {
  const layout = node.type === 'blockquote' ? node.data?.layout : undefined
  if (node.type !== 'blockquote' || !layout || mobileMarkdownBlockIsLiteral(node, depth)) {
    return renderAligned(node, key, ctx, text, depth, renderBlock)
  }
  const renderIn = (
    { children }: Blockquote,
    inner: MarkdownBlockContext,
    innerText: ParagraphText,
    innerDepth: number,
    fills = false
  ): ReactNode[] =>
    children.map((child, index) =>
      renderLaidOut(child, index, inner, innerText, innerDepth, renderBlock, fills)
    )
  switch (layout.name) {
    case 'callout':
      return (
        <MobileCallout key={key} look={layout.look} ctx={ctx} isTall={isTall}>
          {(color) =>
            color
              ? renderIn(
                  node,
                  {
                    ...ctx,
                    tone: tonedIn(ctx.tone, color),
                    listText: [ctx.listText, { color }]
                  },
                  { ...text, style: [text.style, { color }] },
                  depth + 1
                )
              : renderIn(node, ctx, text, depth + 1)
          }
        </MobileCallout>
      )
    case 'grid':
      return (
        <MobileColumns
          key={key}
          gap={ctx.styles.root.gap}
          columns={node.children.flatMap((column, place) =>
            column.type === 'blockquote' && column.data?.layout?.name === 'column'
              ? [
                  {
                    key: keyOf(column) ?? place,
                    share: column.data.layout.share,
                    blocks: renderIn(column, ctx, text, depth + 2, column.children.length === 1)
                  }
                ]
              : []
          )}
        />
      )
    case 'table':
      return (
        <MobileHtmlTable
          key={key}
          widths={layout.widths}
          rows={node.children.flatMap((row) =>
            row.type === 'blockquote'
              ? [
                  {
                    block: row,
                    cells: row.children.flatMap((cell) =>
                      cell.type === 'blockquote' && cell.data?.layout?.name === 'cell'
                        ? [{ place: cell.data.layout, content: cell }]
                        : []
                    )
                  }
                ]
              : []
          )}
          ctx={ctx}
        >
          {(cell, inner, innerText) => renderIn(cell, inner, innerText, depth + 2)}
        </MobileHtmlTable>
      )
    case 'row':
    case 'cell':
    case 'column':
    case 'side':
      return <Fragment key={key}>{renderIn(node, ctx, text, depth + 1)}</Fragment>
  }
}

/**
 * Draws a callout, columns or an HTML table, and what aligned HTML puts on a side; anything else is
 * what `renderBlock` makes of it. Where a page runs, blocks go by the keys they keep.
 */
export const renderLaidOut = (...args: Parameters<typeof layOut>): ReactNode =>
  withKeptKey(args[0], args[1], layOut(...args))

const styles = StyleSheet.create({
  callout: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: 8
  },
  tall: { flexGrow: 1 },
  icon: { textAlign: 'center' },
  body: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', gap: spacing.xl },
  column: { flexShrink: 1, minWidth: 0 },
  wide: { alignSelf: 'stretch' },
  center: { alignItems: 'center' },
  right: { alignItems: 'flex-end' },
  rightInRow: { justifyContent: 'flex-end' }
})
