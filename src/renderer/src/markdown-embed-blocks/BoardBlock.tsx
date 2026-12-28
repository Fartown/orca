import React, { useLayoutEffect, useRef, useState } from 'react'
import '@/assets/mermaid-diagrams.css'
import { bumpMermaidViewEpoch } from '@/components/editor/diagrams/mermaid-view-epoch'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import { svgMarkupDataUri } from '../../../shared/file-preview/svg-document'
import type { BoardMemory } from '../../../shared/markdown-embed-blocks/board/board-view'
import { EmbedBlockToolbar } from './EmbedBlockToolbar'
import { EmbedGuard } from './EmbedGuard'
import { boardSources } from './paper-boards'
import { boardModule } from './board-module'
import { usePrinting } from '@/markdown-embed-blocks/use-printing'
import { useWordsWanted } from '@/markdown-embed-blocks/words-wanted'
import { useWholeMoves } from './use-whole-moves'
import { pictureStops, until, usePictureStop } from './picture-steps'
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
  mermaid = false,
  outdated = false,
  reload,
  onModifierClick,
  fallback
}: {
  markup: string
  size: PanZoomSize
  title: string
  /** The text of the fence the drawing was written as, offered for copying. */
  source?: string
  mermaid?: boolean
  /** Its source has changed since: an export waits for the next drawing. */
  outdated?: boolean
  /** Reads the file it is from again, if it is from one; false when that fails. */
  reload?: () => Promise<boolean>
  /** Handles a modified click on it; true when it did, so the board does not open. */
  onModifierClick?: (event: React.MouseEvent<HTMLDivElement>) => boolean
  /** Shown where there can be no canvas; a picture of the drawing otherwise. */
  fallback?: React.ReactNode
}): React.JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)
  const [tools, setTools] = useState<HTMLDivElement | null>(null)
  const within = useWithinReach(boxRef)
  const printing = usePrinting()
  const isSearched = useWordsWanted(boxRef)
  const module = boardModule.useModule()
  const [broken, setBroken] = useState<string | null>(null)
  const board = broken === markup ? null : module
  const retry = (): Promise<boolean> => {
    setBroken(null)
    return boardModule.retry()
  }
  const fillRef = useRef<(() => void) | null>(null)
  // By who steps here from another picture, from however far.
  const [isAskedFor, setIsAskedFor] = useState(false)
  usePictureStop(boxRef, async () => {
    if (board === null) {
      return null
    }
    setIsAskedFor(true)
    await until(() => fillRef.current !== null)
    return fillRef.current
  })
  const [memory] = useState<BoardMemory>(() => ({ view: null }))
  useWholeMoves(boxRef)

  useLayoutEffect(() => {
    if (boxRef.current) {
      boardSources.set(boxRef.current, { markup, size, title, mermaid })
    }
  }, [markup, mermaid, size, title])

  // Chat rows re-measure only when a block reports that its size has changed.
  useLayoutEffect(() => {
    bumpMermaidViewEpoch()
    return bumpMermaidViewEpoch
  }, [size])

  const boxStyle: React.CSSProperties & Record<`--${string}`, string> = {
    '--board-width': `${size.width}px`
  }
  if (board === null && fallback !== undefined) {
    return <>{fallback}</>
  }
  return (
    <div
      ref={boxRef}
      data-embed-block=""
      data-board-block=""
      data-diagram={mermaid || undefined}
      data-picture-coming={outdated ? title : undefined}
      className="group/embed my-3"
      style={boxStyle}
    >
      {/* What follows can scroll sideways, and these stay. */}
      <div ref={setTools} data-board-tools="" className="relative z-20">
        {board === null ? <EmbedBlockToolbar reload={retry} /> : null}
      </div>
      <div data-board-scroll="">
        <div data-board-place="" className="relative">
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
              {board === null ? (
                <image href={svgMarkupDataUri(markup)} width={size.width} height={size.height} />
              ) : null}
            </svg>
          </div>
          {board && tools && (within || printing || isSearched || isAskedFor) ? (
            <EmbedGuard onFault={() => setBroken(markup)}>
              <board.Board
                markup={markup}
                size={size}
                title={title}
                source={source}
                mermaid={mermaid}
                memory={memory}
                tools={tools}
                reload={reload}
                pictures={pictureStops}
                fillRef={fillRef}
                onLeft={() => setIsAskedFor(false)}
                onModifierClick={onModifierClick}
              />
            </EmbedGuard>
          ) : null}
        </div>
      </div>
    </div>
  )
}
