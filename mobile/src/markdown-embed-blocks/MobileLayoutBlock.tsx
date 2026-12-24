import type { Blockquote, RootContent } from 'mdast'
import { Fragment, useState, type ReactNode } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import type { CalloutLook } from '../../../src/shared/markdown-embed-blocks/layout-look'
import type { PageColor } from '../../../src/shared/markdown-embed-blocks/page-colors'
import type {
  MarkdownBlockContext,
  ParagraphText
} from '../components/markdown/blocks/mobile-markdown-blocks'
import { mobileMarkdownBlockIsLiteral } from '../components/markdown/blocks/mobile-markdown-image-placement'
import { spacing } from '../theme/mobile-theme'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { tonedIn } from './MobileColoredText'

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
  columns: readonly { share: number; blocks: ReactNode }[]
}) {
  // Until it is measured, a grid is taken to be as wide as the page.
  const [width, setWidth] = useState(useWindowDimensions().width)
  const isRow = width >= WIDTH_FOR_COLUMNS
  return (
    <View
      style={isRow ? styles.row : { gap }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      {columns.map(({ share, blocks }, index) => (
        <View
          key={index}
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
  return (
    <View key={key} style={blocks}>
      {renderBlock(node, key, aligned, { ...text, style: [text.style, words] }, depth)}
    </View>
  )
}

/**
 * Draws a callout or columns, and what aligned HTML puts on a side; anything else is what
 * `renderBlock` makes of it.
 */
export function renderLaidOut(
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
          columns={node.children.flatMap((column) =>
            column.type === 'blockquote' && column.data?.layout?.name === 'column'
              ? [
                  {
                    share: column.data.layout.share,
                    blocks: renderIn(column, ctx, text, depth + 2, column.children.length === 1)
                  }
                ]
              : []
          )}
        />
      )
    default:
      return <Fragment key={key}>{renderIn(node, ctx, text, depth + 1)}</Fragment>
  }
}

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
  right: { alignItems: 'flex-end' }
})
