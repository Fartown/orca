import type { ReactNode } from 'react'
import { renderMobileMarkdownCarouselCode } from '../components/markdown/blocks/MobileMarkdownImageCarousel'
import { markdownDiagramEmbedLanguage } from '../../../src/shared/markdown-embed-blocks/diagram-embed-language'
import { MobileDiagramEmbedBlock } from './MobileDiagramEmbedBlock'

/**
 * What a finished fence draws as instead of code: a svg or plantuml picture, else the image
 * carousel upstream already draws. One call, because the block renderer is at its line limit.
 */
export function renderMobileFenceDrawing(
  language: string | null | undefined,
  source: string,
  key: number,
  renderImage: Parameters<typeof renderMobileMarkdownCarouselCode>[3],
  base: number
): ReactNode | null {
  const diagram = markdownDiagramEmbedLanguage(language)
  return diagram ? (
    <MobileDiagramEmbedBlock key={key} language={diagram} source={source} base={base} />
  ) : (
    renderMobileMarkdownCarouselCode(language, source, key, renderImage)
  )
}
