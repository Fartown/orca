import { useMemo, type ReactNode } from 'react'
import type { TextStyle } from 'react-native'
import { shownTextColors } from '../../../src/shared/markdown-embed-blocks/text-colors'
import type {
  MarkdownInlineContext,
  SpanStyle
} from '../components/markdown/parsing/mobile-markdown-inline'
import type { MarkdownTone } from '../components/markdown/mobile-markdown-styles'
import { MarkdownText } from '../components/markdown/mobile-markdown-text'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { rgbOfName } from './mobile-text-colors'

/** The tone of words that have a color of their own, whatever else they are. */
export function tonedIn(tone: MarkdownTone, color: string | undefined): MarkdownTone {
  const tint = (style: TextStyle | null | undefined): TextStyle => ({ ...style, color })
  return color
    ? {
        ...tone,
        text: tint(tone.text),
        secondary: tint(tone.secondary),
        inlineCode: tint(tone.inlineCode),
        heading: tint(tone.heading ?? tone.text)
      }
    : tone
}

/** Words in the colors a document gives them, each as Feishu shows it in this theme. */
export function MobileColoredText({
  colors,
  ctx,
  outer,
  children
}: {
  colors: string
  ctx: MarkdownInlineContext
  outer: SpanStyle
  children: (ctx: MarkdownInlineContext, outer: SpanStyle) => ReactNode
}) {
  const dark = useMobileColorScheme() === 'dark'
  const { color, backgroundColor } = useMemo(
    () => shownTextColors(colors, dark, rgbOfName),
    [colors, dark]
  )
  const inked = color ? [outer, { color }] : outer
  return (
    // What is behind the words is drawn once: it lets some of the page through.
    <MarkdownText style={backgroundColor ? [inked, { backgroundColor }] : inked}>
      {children({ ...ctx, tone: tonedIn(ctx.tone, color) }, inked)}
    </MarkdownText>
  )
}
