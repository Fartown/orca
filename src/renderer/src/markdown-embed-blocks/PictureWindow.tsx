import type React from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy } from 'lucide-react'
import { copyImageAsPng } from '@/components/editor/document-images/PanZoomImageDialog'
import { IMAGE_VIEWER_ZOOM_STEP } from '@/components/editor/viewer-viewport/image-viewer-zoom'
import { DownloadImageButton } from '@/components/markdown-reader/image/DownloadImageButton'
import { PortalContainerContext } from '@/components/ui/portal-container-context'
import { TooltipProvider } from '@/components/ui/tooltip'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import {
  createBoardView,
  type BoardView
} from '../../../shared/markdown-embed-blocks/board/board-view'
import { FillingZoomControls } from './board/BoardTools'
import { followBoardWheel } from './board/board-wheel'
import { useBoardKeys } from './board/use-board-keys'
import { EmbedIconButton } from './EmbedBlockToolbar'
import { FILLING_SURFACE, FillingCard, keepFocusInside } from './FillingCard'
import { sectionOf } from './section-of'
import { startAsInText, toggleDetail } from './start-as-in-text'
import { useFillingWindow } from './use-filling-window'

/** How far a small picture grows to fill the window: photos blur, drawings do not. */
const LARGEST = { photo: 2, drawing: 3 }
const DOUBLE_TAP_MS = 300
const OPENING = { duration: 240, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
const CLOSING = { ...OPENING, duration: 180, direction: 'reverse', fill: 'forwards' } as const

/** The picture grows out of the text, or goes back into it; all around it fades. */
function playMove(
  options: KeyframeAnimationOptions & { duration: number },
  thumbnail: Element,
  { surface, canvas, layer }: Record<'surface' | 'canvas' | 'layer', HTMLElement>
): Promise<unknown> {
  const from = thumbnail.getBoundingClientRect()
  const { left, top } = canvas.getBoundingClientRect()
  const scale = from.width / layer.offsetWidth
  const transform = `translate(${from.left - left}px, ${from.top - top}px) scale(${scale})`
  const clear = { backgroundColor: 'transparent', boxShadow: 'none' }
  // Else there would be two of it.
  thumbnail.animate({ visibility: ['hidden', 'hidden'] }, options.duration)
  const card = canvas.parentElement
  for (const ground of [surface, card]) {
    ground?.animate([{ offset: 0, ...clear }], options)
  }
  card?.animate({ overflow: ['visible', 'visible'] }, options.duration)
  canvas.animate({ overflow: ['visible', 'visible'] }, options.duration)
  for (const part of [...surface.children, ...(card?.children ?? [])]) {
    if (part !== card && part !== canvas) {
      part.animate({ opacity: [0, 1] }, options)
    }
  }
  return layer.animate([{ offset: 0, transform }], options).finished
}

/** A picture of the document over the whole window. */
export function PictureWindow({
  src,
  size,
  title,
  source,
  thumbnail,
  isDrawing,
  canCopy,
  onClose
}: {
  src: string
  size: PanZoomSize
  title: string
  /** What the document says the picture is, for the name of a download. */
  source: string | undefined
  /** The picture in the text. */
  thumbnail: HTMLImageElement
  isDrawing: boolean
  canCopy: boolean
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLImageElement>(null)
  const [view, setView] = useState<BoardView | null>(null)
  const [section] = useState(() => sectionOf(thumbnail))
  const tap = useRef({ at: Number.NEGATIVE_INFINITY })
  const isClosing = useRef(false)

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const layer = layerRef.current
    if (!surface || !canvas || !layer) {
      return
    }
    const opener = document.activeElement
    surface.focus({ preventScroll: true })
    const next = createBoardView(
      canvas,
      layer,
      size,
      { view: null },
      { upscale: isDrawing ? LARGEST.drawing : LARGEST.photo, keepsEdges: true }
    )
    next.setFilling(true)
    startAsInText(next, canvas, size, thumbnail)
    if (!readPrefersReducedMotion()) {
      void playMove(OPENING, thumbnail, { surface, canvas, layer })
    }
    const stopWheel = followBoardWheel(canvas, next, true)
    setView(next)
    return () => {
      stopWheel()
      next.dispose()
      if (opener instanceof HTMLElement) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [isDrawing, size, surface, thumbnail])

  const close = (): void => {
    const canvas = canvasRef.current
    const layer = layerRef.current
    if (isClosing.current) {
      return
    }
    isClosing.current = true
    if (!surface || !canvas || !layer || !thumbnail.isConnected || readPrefersReducedMotion()) {
      onClose()
      return
    }
    // The text below it can be used already.
    surface.style.setProperty('pointer-events', 'none')
    void playMove(CLOSING, thumbnail, { surface, canvas, layer }).finally(onClose)
  }
  const zoom = {
    in: () => view?.zoomBy(IMAGE_VIEWER_ZOOM_STEP),
    out: () => view?.zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP),
    reset: () => view?.fit()
  }
  useFillingWindow(surface, true, { close, zoom: (direction) => zoom[direction]() })
  // Along with the window, which keeps every key that is not asked for before it.
  useBoardKeys(surface !== null, (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return undefined
    }
    return { Escape: close, '+': zoom.in, '=': zoom.in, '-': zoom.out, '0': zoom.reset }[event.key]
  })

  const onClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (!view || view.wasDragged()) {
      return
    }
    if (event.target === event.currentTarget) {
      close()
      return
    }
    // Not every browser of a phone makes a double click out of two taps.
    const isSecond = event.timeStamp - tap.current.at < DOUBLE_TAP_MS
    tap.current.at = isSecond ? Number.NEGATIVE_INFINITY : event.timeStamp
    if (isSecond) {
      toggleDetail(view, isDrawing, event)
    }
  }

  const about = [
    title,
    `${Math.round(size.width)} × ${Math.round(size.height)}`,
    section && t('markdownReader.pictureFrom', 'in “{{section}}”', { section })
  ]
  return createPortal(
    <div
      ref={setSurface}
      role="dialog"
      aria-modal
      aria-label={title}
      data-state="open"
      data-picture-window=""
      tabIndex={-1}
      onKeyDown={keepFocusInside}
      onClick={(event) => {
        // Not to the text that the picture is in, which acts on clicks.
        event.stopPropagation()
        if (event.target === event.currentTarget) {
          close()
        }
      }}
      className={cn(FILLING_SURFACE, 'z-50 outline-none')}
    >
      <PortalContainerContext value={surface}>
        <TooltipProvider>
          <FillingCard
            title={about.filter(Boolean).join(' · ')}
            hint={t(
              'markdownEmbedBlocks.pictureHint',
              'Double-click to enlarge · Scroll to zoom · Drag to move · Esc to close'
            )}
            onExit={close}
            tools={
              <>
                {view ? <FillingZoomControls view={view} /> : null}
                {canCopy ? (
                  <EmbedIconButton
                    label={t('auto.components.editor.PanZoomImageDialog.copyPng', 'Copy as PNG')}
                    onClick={() => void copyImageAsPng(src, size, undefined)}
                  >
                    <Copy className="size-3.5" />
                  </EmbedIconButton>
                ) : null}
                <DownloadImageButton src={src} source={source} title={title} />
              </>
            }
          >
            <div
              ref={canvasRef}
              className="relative min-h-0 flex-1 cursor-grab overflow-hidden select-none data-dragging:cursor-grabbing"
              onClick={onClick}
            >
              <img
                ref={layerRef}
                src={src}
                alt={title}
                draggable={false}
                className="absolute top-0 left-0 max-w-none origin-top-left"
                style={size}
              />
            </div>
          </FillingCard>
        </TooltipProvider>
      </PortalContainerContext>
    </div>,
    document.body
  )
}
