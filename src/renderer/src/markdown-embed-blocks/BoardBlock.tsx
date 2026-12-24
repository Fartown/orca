import React, { useLayoutEffect, useRef, useState } from 'react'
import '@/assets/mermaid-diagrams.css'
import { bumpMermaidViewEpoch } from '@/components/editor/diagrams/mermaid-view-epoch'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import { svgMarkupDataUri } from '../../../shared/file-preview/svg-document'
import type { BoardMemory } from './board/board-view'
import { useBoardModule } from './use-board-module'
import { usePrinting } from './use-printing'
import { useWithinReach } from './use-within-reach'

/** How many times its width a place in the document gets at most; the whole drawing fits into it. */
const TALLEST = 1.8

/**
 * A drawing in the document. Its place is an empty `svg` in `.mermaid-block`, the shape every
 * surface already sizes and measures diagrams by; the canvas over it is there only while the
 * reader is near.
 */
export function BoardBlock({
  markup,
  size,
  title,
  source,
  mermaid = false
}: {
  markup: string
  size: PanZoomSize
  title: string
  /** The text of the fence the drawing was written as, offered for copying. */
  source?: string
  mermaid?: boolean
}): React.JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)
  const within = useWithinReach(boxRef)
  const printing = usePrinting()
  const board = useBoardModule()
  const [memory] = useState<BoardMemory>(() => ({ view: null }))

  // Chat rows re-measure only when a block reports that its size has changed.
  useLayoutEffect(() => {
    bumpMermaidViewEpoch()
    return bumpMermaidViewEpoch
  }, [size])

  return (
    <div ref={boxRef} className="group/embed relative my-3">
      <div className="mermaid-block">
        <svg
          viewBox={`0 0 ${size.width} ${size.height}`}
          width={size.width}
          height={size.height}
          role="img"
          aria-label={title}
          className="block"
          style={
            size.height > size.width * TALLEST
              ? { width: '100%', aspectRatio: 1 / TALLEST, maxHeight: size.height }
              : undefined
          }
        >
          {/* Without the canvas's code the drawing is still a picture. */}
          {board === null ? (
            <image href={svgMarkupDataUri(markup)} width={size.width} height={size.height} />
          ) : null}
        </svg>
      </div>
      {board && (within || printing) ? (
        <board.Board
          markup={markup}
          size={size}
          title={title}
          source={source}
          mermaid={mermaid}
          memory={memory}
        />
      ) : null}
    </div>
  )
}
