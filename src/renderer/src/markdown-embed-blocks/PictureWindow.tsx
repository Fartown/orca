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
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import {
  createBoardView,
  type BoardView
} from '../../../shared/markdown-embed-blocks/board/board-view'
import { BoardZoomControls, ToolDivider } from './board/BoardTools'
import { followBoardWheel } from './board/board-wheel'
import { useBoardKeys } from './board/use-board-keys'
import { EmbedIconButton } from './EmbedBlockToolbar'
import { FillingHeader, FillingTools } from './FillingHeader'
import { useFillingWindow } from './use-filling-window'

/** How far a small picture grows to fill the window: photos blur, drawings do not. */
const LARGEST = { photo: 2, drawing: 3 }
const DOUBLE_TAP_MS = 300
const OPENING = { duration: 240, easing: 'cubic-bezier(0.2, 0, 0, 1)' }

/** The heading that a picture is under: the text around it is covered. */
function sectionOf(picture: Element): string {
  const headings = picture.closest('.markdown-body')?.querySelectorAll('h1, h2, h3, h4, h5, h6')
  const heading = Array.from(headings ?? []).findLast(
    (each) => each.compareDocumentPosition(picture) & Node.DOCUMENT_POSITION_FOLLOWING
  )
  return Array.from(heading?.childNodes ?? [])
    .filter((part) => !(part instanceof Element && part.matches('[data-orca-export-hide]')))
    .map((part) => part.textContent)
    .join('')
    .trim()
}

/** The whole picture, but one that would then be far smaller than in the text starts at its top. */
function showFromText(view: BoardView, canvas: HTMLElement, size: PanZoomSize, width: number) {
  const inText = width / size.width
  if (view.placement().scale < inText * 0.75) {
    const middle = Math.min(canvas.clientHeight / 2 / inText, size.height / 2)
    view.centerOn({ x: size.width / 2, y: middle }, inText)
  }
}

function growOutOf(from: DOMRect, surface: HTMLElement, canvas: HTMLElement, layer: HTMLElement) {
  if (readPrefersReducedMotion()) {
    return
  }
  const { left, top } = canvas.getBoundingClientRect()
  const scale = from.width / layer.offsetWidth
  const transform = `translate(${from.left - left}px, ${from.top - top}px) scale(${scale})`
  layer.animate([{ offset: 0, transform }], OPENING)
  surface.animate([{ offset: 0, backgroundColor: 'transparent' }], OPENING)
  surface.firstElementChild?.animate({ opacity: [0, 1] }, OPENING)
}

/** A picture of the document over the whole window, handled as a board is. */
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
  const press = useRef({ isTouch: false, at: Number.NEGATIVE_INFINITY })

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
      { upscale: isDrawing ? LARGEST.drawing : LARGEST.photo }
    )
    next.setFilling(true)
    const from = thumbnail.getBoundingClientRect()
    showFromText(next, canvas, size, from.width)
    growOutOf(from, surface, canvas, layer)
    const stopWheel = followBoardWheel(canvas, next)
    setView(next)
    return () => {
      stopWheel()
      next.dispose()
      if (opener instanceof HTMLElement) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [isDrawing, size, surface, thumbnail])

  const zoom = {
    in: () => view?.zoomBy(IMAGE_VIEWER_ZOOM_STEP),
    out: () => view?.zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP),
    reset: () => view?.fit()
  }
  useFillingWindow(surface, true, { close: onClose, zoom: (direction) => zoom[direction]() })
  useBoardKeys(true, (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return undefined
    }
    return { Escape: onClose, '+': zoom.in, '=': zoom.in, '-': zoom.out, '0': zoom.reset }[
      event.key
    ]
  })

  const onClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (!view || view.wasDragged()) {
      return
    }
    if (event.target === event.currentTarget) {
      onClose()
      return
    }
    const { isTouch, at } = press.current
    const isSecond = event.timeStamp - at < DOUBLE_TAP_MS
    press.current.at = isSecond ? Number.NEGATIVE_INFINITY : event.timeStamp
    // A finger taps twice; a mouse clicks once, and a double click is not there and back.
    if (isTouch !== isSecond) {
      return
    }
    if (event.currentTarget.hasAttribute('data-zoomed')) {
      view.fit()
    } else {
      const actual = 1 / view.placement().scale
      view.zoomAt(Math.max(1.5, Math.min(actual, 4)), { x: event.clientX, y: event.clientY })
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
      // Not to the text that the picture is in, which acts on clicks.
      onClick={(event) => event.stopPropagation()}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background text-foreground outline-none [-webkit-app-region:no-drag]"
    >
      <PortalContainerContext value={surface}>
        <TooltipProvider>
          <FillingHeader title={about.filter(Boolean).join(' · ')} onExit={onClose}>
            <FillingTools>
              {canCopy ? (
                <EmbedIconButton
                  label={t('auto.components.editor.PanZoomImageDialog.copyPng', 'Copy as PNG')}
                  onClick={() => void copyImageAsPng(src, size, undefined)}
                >
                  <Copy className="size-3.5" />
                </EmbedIconButton>
              ) : null}
              <DownloadImageButton src={src} source={source} title={title} />
              <ToolDivider />
              {view ? <BoardZoomControls view={view} /> : null}
            </FillingTools>
          </FillingHeader>
        </TooltipProvider>
        <div
          ref={canvasRef}
          className="relative min-h-0 flex-1 cursor-zoom-in overflow-hidden select-none data-dragging:cursor-grabbing data-zoomed:cursor-grab max-md:pointer-coarse:mb-17"
          onPointerDown={({ pointerType }) => {
            press.current.isTouch = pointerType === 'touch'
          }}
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
      </PortalContainerContext>
    </div>,
    document.body
  )
}
