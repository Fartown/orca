import React, { useMemo } from 'react'
import '@/assets/mermaid-diagrams.css'
import { useTranslate } from '@/i18n/use-translate'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import { readSvgEmbedImage } from '../../../shared/markdown-embed-blocks/svg-embed-source'
import { BoardBlock } from './BoardBlock'

// What a browser gives an image that declares no size of its own.
const UNSIZED: PanZoomSize = { width: 300, height: 150 }

const titleOf = (markup: string): string =>
  /<title[^>]*>([^<]*)<\/title>/.exec(markup)?.[1].trim() ?? ''

/** SVG source as a board; source that is not one drawing is shown as it was written. */
export function SvgBoard({
  markup: written,
  title,
  source
}: {
  markup: string
  title?: string
  /** Set for a fence, whose text can be copied. */
  source?: string
}): React.JSX.Element {
  const t = useTranslate()
  const image = useMemo(() => readSvgEmbedImage(written), [written])
  if (!image) {
    return (
      <div className="mermaid-block">
        <div className="mermaid-error">
          {t('auto.components.editor.MermaidBlock.dcc132e691', 'Diagram error:')}{' '}
          {t('markdownEmbedBlocks.invalidSvg', 'Not a valid SVG image')}
        </div>
        <pre>
          <code>{written}</code>
        </pre>
      </div>
    )
  }
  return (
    <BoardBlock
      markup={image.markup}
      size={image.size ?? UNSIZED}
      title={title || titleOf(image.markup) || t('markdownEmbedBlocks.board', 'Board')}
      source={source}
    />
  )
}
