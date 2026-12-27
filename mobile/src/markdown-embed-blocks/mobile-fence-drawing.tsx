import type { ReactNode } from 'react'
import { markdownDiagramEmbedLanguage } from '../../../src/shared/markdown-embed-blocks/diagram-embed-language'
import { HTML_BOX_LANGUAGE } from '../../../src/shared/markdown-embed-blocks/embed-language'
import {
  EMBED_IN_FEISHU_LANGUAGE,
  EMPTY_EMBED_LANGUAGE,
  languageOfEmbedFile
} from '../../../src/shared/markdown-embed-blocks/embed-tag-code'
import type { MarkdownBlockContext } from '../components/markdown/blocks/mobile-markdown-blocks'
import { MobileMarkdownCodeBlock } from '../components/markdown/blocks/MobileMarkdownCodeBlock'
import { renderMobileMarkdownCarouselCode } from '../components/markdown/blocks/MobileMarkdownImageCarousel'
import { MermaidDiagram } from '../components/mermaid/MermaidDiagram'
import { MobileDiagramEmbedBlock } from './MobileDiagramEmbedBlock'
import { MobileEmbedFileBlock } from './MobileEmbedFileBlock'
import { MobileHtmlBoxBlock, MobileHtmlBoxFileBlock } from './MobileHtmlBoxBlock'
import { MobileEmbedFileLink, MobileEmbedNote } from './MobileEmbedNote'

type FenceContext = Pick<
  MarkdownBlockContext,
  'renderImage' | 'onOpenFile' | 'styles' | 'textScale'
>

/** The languages of a file's text that is shown in its place, as in a fence. */
const DRAWN_FROM_FILES = new Set(['svg', 'mermaid', 'plantuml'])

function renderEmbedFile(
  language: string,
  path: string,
  key: number,
  ctx: FenceContext,
  base: number
): ReactNode {
  const link = <MobileEmbedFileLink key={key} path={path} onOpenFile={ctx.onOpenFile} />
  if (language === HTML_BOX_LANGUAGE) {
    return <MobileHtmlBoxFileBlock key={key} path={path} fallback={link} />
  }
  if (!DRAWN_FROM_FILES.has(language)) {
    return link
  }
  return (
    <MobileEmbedFileBlock
      key={key}
      language={language}
      path={path}
      fallback={(language === 'svg' && ctx.renderImage?.(path, '')) || link}
      draw={(text) =>
        language === 'mermaid' ? (
          <MermaidDiagram source={text} base={base} />
        ) : language === 'svg' ? (
          <MobileDiagramEmbedBlock source={text} base={base} />
        ) : (
          <MobileMarkdownCodeBlock
            code={text.trimEnd()}
            language={language}
            codeText={ctx.styles.codeText}
            textScale={ctx.textScale}
            fadeColor={String(ctx.styles.codeFade.backgroundColor)}
          />
        )
      }
    />
  )
}

/**
 * What a finished fence or tag draws as instead of code: a svg picture, a file beside the document,
 * else the image carousel upstream already draws. One call, because the block renderer is at its
 * line limit.
 */
export function renderMobileFenceDrawing(
  language: string | null | undefined,
  source: string,
  key: number,
  ctx: FenceContext,
  base: number
): ReactNode | null {
  const file = languageOfEmbedFile(language ?? '')
  if (file !== null) {
    return renderEmbedFile(file, source, key, ctx, base)
  }
  if (language === EMBED_IN_FEISHU_LANGUAGE || language === EMPTY_EMBED_LANGUAGE) {
    return <MobileEmbedNote key={key} tag={source} empty={language === EMPTY_EMBED_LANGUAGE} />
  }
  if (language === HTML_BOX_LANGUAGE) {
    return (
      <MobileHtmlBoxBlock
        key={key}
        source={source}
        fallback={
          <MobileMarkdownCodeBlock
            code={source.trimEnd()}
            language="html"
            codeText={ctx.styles.codeText}
            textScale={ctx.textScale}
            fadeColor={String(ctx.styles.codeFade.backgroundColor)}
          />
        }
      />
    )
  }
  return markdownDiagramEmbedLanguage(language) ? (
    <MobileDiagramEmbedBlock key={key} source={source} base={base} />
  ) : (
    renderMobileMarkdownCarouselCode(language, source, key, ctx.renderImage)
  )
}
