import type React from 'react'
import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { readSvgIntrinsicSize } from '../../../shared/file-preview/svg-document'
import { BoardBlock } from './BoardBlock'

/** A drawn Mermaid diagram as a board. */
export function MermaidBoard({
  svg,
  source,
  fallback
}: {
  svg: string
  source: string
  /** Shown where the canvas's code cannot be loaded. */
  fallback: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const size = useMemo(() => readSvgIntrinsicSize(svg) ?? { width: 300, height: 150 }, [svg])
  return (
    <BoardBlock
      markup={svg}
      size={size}
      title={t('markdownEmbedBlocks.mermaidDiagram', 'Mermaid diagram')}
      source={source}
      mermaid
      fallback={fallback}
    />
  )
}
