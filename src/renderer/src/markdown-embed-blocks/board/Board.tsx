import React, {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import { IMAGE_VIEWER_ZOOM_STEP } from '@/lib/editor/view-state/image-viewer-zoom'
import { PortalContainerContext } from '@/components/ui/portal-container-context'
import { useTranslate } from '@/i18n/use-translate'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { cn } from '@/lib/class-names'
import type { PanZoomSize } from '../../../../shared/document-preview/pan-zoom-view'
import { EmbedBlockToolbar, ToolDivider } from '../EmbedBlockToolbar'
import { EmbedIconButton } from '../EmbedIconButton'
import { FILLING_SURFACE, FillingCard, keepFocusInside } from '../FillingCard'
import { PictureStepButtons } from '../PictureStepButtons'
import { usePictureSteps, type pictureStops } from '../picture-steps'
import { sectionOf } from '../section-of'
import { startAsInText, toggleDetail } from '../start-as-in-text'
import { useDocumentDarkMode } from '../use-document-dark-mode'
import { useFillingWindow } from '../use-filling-window'
import { useSwipeSteps } from '../use-swipe-steps'
import {
  drawInto,
  readBoardDrawing
} from '../../../../shared/markdown-embed-blocks/board/board-drawing'
import { lazyBoardNodes } from '../../../../shared/markdown-embed-blocks/board/board-nodes'
import { boardPaper } from '../../../../shared/markdown-embed-blocks/board/board-paper'
import type {
  BoardPick,
  BoardScene
} from '../../../../shared/markdown-embed-blocks/board/board-picks'
import { markMissingPictures } from '../../../../shared/markdown-embed-blocks/board/board-pictures'
import { followSectionTitles } from '../../../../shared/markdown-embed-blocks/board/board-titles'
import {
  createBoardView,
  type BoardMemory,
  type BoardView
} from '../../../../shared/markdown-embed-blocks/board/board-view'
import { BoardDownloads } from './BoardDownloads'
import { BoardSearch } from './BoardSearch'
import { BoardSelection } from './BoardSelection'
import { BoardZoomControls, FillingZoomControls } from './BoardTools'
import { followBoardWheel } from './board-wheel'
import { matchMermaidToPage } from './mermaid-page-colors'
import { useBoardClicks } from './use-board-clicks'
import { isCommand, useBoardKeys } from './use-board-keys'
import { useBoardOpening } from './use-board-opening'

export type BoardProps = {
  markup: string
  size: PanZoomSize
  title: string
  /** The text of the fence the drawing was written as, offered for copying. */
  source?: string
  /** Mermaid diagrams take their colours from the page. */
  mermaid: boolean
  memory: BoardMemory
  /** The place of its tools in the document, beside what may scroll. */
  tools: HTMLElement
  /** Reads the file it is from again, if it is from one; false when that fails. */
  reload?: () => Promise<boolean>
  /** What a reader can go to from it. */
  pictures: typeof pictureStops
  /** Gets what fills the window with it at once, while it is drawn. */
  fillRef: RefObject<(() => void) | null>
  /** It no longer fills the window. */
  onLeft: () => void
  /** Handles a modified click in the document; true when it did, so the board does not open. */
  onModifierClick?: (event: React.MouseEvent<HTMLDivElement>) => boolean
}

type Drawn = BoardScene & { view: BoardView }

/** A diagram is looked at, as a picture is; on a board one works. */
const DIAGRAM_IN_WINDOW = { upscale: 3, keepsEdges: true }

/** A drawing the reader can zoom and move in the document, and open to pick things from. */
export function Board({
  markup,
  size,
  title,
  source,
  mermaid,
  memory,
  tools,
  reload,
  pictures,
  fillRef,
  onLeft,
  onModifierClick
}: BoardProps): React.JSX.Element {
  const t = useTranslate()
  const dark = useDocumentDarkMode()
  const canvasRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  const [drawn, setDrawn] = useState<Drawn | null>(null)
  const [paper, setPaper] = useState<string | null>(null)
  const [filling, setFilling] = useState(false)
  const isPassedOn = useRef(false)
  const [picked, setPicked] = useState<BoardPick | null>(null)
  /** How often the reader asked to search; zero while the search is closed. */
  const [searching, setSearching] = useState(0)

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const layer = layerRef.current
    const root = readBoardDrawing(markup)
    if (!canvas || !layer || !root) {
      return
    }
    markMissingPictures(root)
    // Paper is narrower than the window, and only a drawing that has one shrinks with its place.
    if (!root.hasAttribute('viewBox')) {
      root.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`)
    }
    drawInto(layer, root)
    // Where a diagram finds the theme's colours.
    layer.classList.toggle('pele', mermaid === true)
    const view = createBoardView(
      canvas,
      layer,
      size,
      memory,
      mermaid ? DIAGRAM_IN_WINDOW : undefined
    )
    const stopTitles = followSectionTitles(root, view)
    setDrawn({ root, view, nodes: lazyBoardNodes(markup) })
    return () => {
      stopTitles()
      view.dispose()
      layer.shadowRoot?.replaceChildren()
      setDrawn(null)
      setPicked(null)
    }
  }, [markup, memory, mermaid, size])

  useLayoutEffect(() => {
    if (drawn && !mermaid) {
      setPaper(boardPaper(drawn.root, markup, dark))
    }
  }, [dark, drawn, markup, mermaid])
  useLayoutEffect(() => {
    if (drawn && mermaid && layerRef.current) {
      matchMermaidToPage(layerRef.current, drawn.root, markup)
    }
  }, [dark, drawn, filling, markup, mermaid])

  // Filling the window moves the same content to the top layer, so nothing is drawn twice.
  useLayoutEffect(() => {
    if (!surface || filling === surface.matches(':popover-open')) {
      return
    }
    if (filling) {
      surface.showPopover()
      surface.focus({ preventScroll: true })
    } else {
      surface.hidePopover()
      // The next picture has the focus already.
      if (!isPassedOn.current) {
        expandRef.current?.focus({ preventScroll: true })
      }
      isPassedOn.current = false
    }
  }, [filling, surface])
  // After the canvas has its new size.
  useLayoutEffect(() => {
    drawn?.view.setFilling(filling)
    if (drawn && filling && mermaid && canvasRef.current) {
      startAsInText(drawn.view, canvasRef.current, size, tools.parentElement!.querySelector('svg')!)
    }
  }, [drawn, filling, mermaid, size, tools])
  useEffect(
    () =>
      filling && drawn && canvasRef.current
        ? followBoardWheel(canvasRef.current, drawn.view, mermaid)
        : undefined,
    [drawn, filling, mermaid]
  )

  const fill = (fills: boolean): void => {
    setFilling(fills)
    setSearching(0)
  }
  const opening = useBoardOpening({ surface, canvasRef, layerRef, tools, drawn }, fill)
  const { open } = opening
  const steps = usePictureSteps(
    pictures,
    filling ? tools.closest('[data-board-block]') : null,
    () => {
      isPassedOn.current = true
      fill(false)
    }
  )
  useSwipeSteps(filling && mermaid ? surface : null, drawn?.view ?? null, size, steps)
  const close = (): void => {
    steps?.stop()
    opening.close()
  }
  const fillAtOnce = useEffectEvent(() => fill(true))
  useEffect(() => {
    fillRef.current = drawn ? () => fillAtOnce() : null
    return () => {
      fillRef.current = null
    }
  }, [drawn, fillRef])
  const onEnd = useEffectEvent(onLeft)
  useEffect(() => (filling ? () => onEnd() : undefined), [filling])

  const zoom = {
    in: () => drawn?.view.zoomBy(IMAGE_VIEWER_ZOOM_STEP),
    out: () => drawn?.view.zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP),
    reset: () => drawn?.view.fit()
  }
  const zoomKeys: Record<string, () => void> = {
    '+': zoom.in,
    '=': zoom.in,
    '-': zoom.out,
    '0': zoom.reset,
    ArrowLeft: () => steps?.go(-1),
    ArrowRight: () => steps?.go(1)
  }
  useFillingWindow(surface, filling, {
    close,
    zoom: (direction) => zoom[direction]()
  })
  useBoardKeys(filling, (event) => {
    if (event.key === 'Escape') {
      if (surface?.querySelector(':popover-open')) {
        return undefined
      }
      return picked ? () => setPicked(null) : searching ? () => setSearching(0) : close
    }
    if (isCommand(event, 'f')) {
      return () => setSearching((times) => times + 1)
    }
    const takesText = event.target instanceof HTMLInputElement
    if (event.metaKey || event.ctrlKey || event.altKey || takesText) {
      return undefined
    }
    return zoomKeys[event.key]
  })

  const clicks = useBoardClicks({
    drawn,
    filling,
    picked,
    onPick: setPicked,
    onOpen: open,
    onBlank: close,
    isDiagram: mermaid,
    onModifierClick
  })

  const section = filling && mermaid ? sectionOf(tools) : ''
  const board = useMemo(
    () => drawn && { ...drawn, markup, size, title, source, paper, mermaid },
    [drawn, markup, mermaid, paper, size, source, title]
  )
  return (
    <>
      {/* A finger opens the board to work on it; only a pointer that hovers gets tools in the page. */}
      {createPortal(
        <div data-board-toolbar="" className="hidden can-hover:contents">
          <EmbedBlockToolbar fillRef={expandRef} onFill={open} reload={reload}>
            {board ? (
              <>
                <BoardDownloads board={board} />
                <ToolDivider />
                <BoardZoomControls view={board.view} />
              </>
            ) : null}
          </EmbedBlockToolbar>
        </div>,
        tools
      )}
      <div
        ref={setSurface}
        popover="manual"
        tabIndex={-1}
        data-board={drawn ? 'drawn' : 'empty'}
        {...(filling
          ? { role: 'dialog', 'aria-modal': true, 'aria-label': title, 'data-state': 'open' }
          : {})}
        onKeyDown={filling ? keepFocusInside : undefined}
        onClick={(event) => {
          if (filling && event.target === event.currentTarget) {
            close()
          }
        }}
        className={cn(
          'm-0 border-0 text-inherit outline-none',
          !filling && 'p-0',
          filling
            ? FILLING_SURFACE
            : 'absolute! inset-0! block! size-auto max-h-none max-w-none overflow-hidden rounded-md bg-transparent ring-1 ring-transparent transition-shadow group-hover/embed:ring-ring group-data-[pointed]/embed:ring-ring'
        )}
      >
        <PortalContainerContext value={surface}>
          <FillingCard
            isOpen={filling}
            title={[
              steps?.place,
              title,
              section && t('markdownReader.pictureFrom', 'in “{{section}}”', { section })
            ]
              .filter(Boolean)
              .join(' · ')}
            hint={[
              steps && t('markdownEmbedBlocks.stepHint', '← → for the others'),
              mermaid
                ? t(
                    'markdownEmbedBlocks.pictureHint',
                    'Double-click to enlarge · Scroll to zoom · Drag to move · Esc to close'
                  )
                : t(
                    'markdownEmbedBlocks.boardHint',
                    'Click to select · Scroll or drag to move · Pinch or {{key}}+scroll to zoom · Esc to close',
                    { key: getShortcutPlatform() === 'darwin' ? '⌘' : 'Ctrl' }
                  )
            ]
              .filter(Boolean)
              .join(' · ')}
            beside={steps ? <PictureStepButtons steps={steps} /> : null}
            onExit={close}
            tools={
              board ? (
                <>
                  <FillingZoomControls view={board.view} />
                  <ToolDivider />
                  <EmbedIconButton
                    label={t('common.search', 'Search')}
                    aria-pressed={searching > 0}
                    variant={searching > 0 ? 'secondary' : 'ghost'}
                    onClick={() => setSearching((times) => (times > 0 ? 0 : 1))}
                  >
                    <Search className="size-3.5" />
                  </EmbedIconButton>
                  <BoardDownloads board={board} />
                </>
              ) : null
            }
          >
            <div className={cn('relative', filling ? 'min-h-0 flex-1' : 'size-full')}>
              <div
                ref={canvasRef}
                style={{ backgroundColor: paper ?? undefined }}
                className={cn(
                  'absolute inset-0 overflow-hidden select-none data-dragging:cursor-grabbing',
                  filling ? mermaid && 'cursor-grab' : 'cursor-zoom-in data-zoomed:cursor-grab'
                )}
                {...clicks}
                onDoubleClick={(event) => {
                  if (filling && mermaid && drawn && canvasRef.current) {
                    toggleDetail(drawn.view, true, event)
                  }
                }}
              >
                <div
                  ref={layerRef}
                  data-board-layer=""
                  className="absolute top-0 left-0 block origin-top-left"
                  style={size}
                />
              </div>
              {board && picked && filling ? <BoardSelection board={board} pick={picked} /> : null}
              {board && searching > 0 ? (
                <BoardSearch
                  board={board}
                  asked={searching}
                  onClose={() => {
                    setSearching(0)
                    surface?.focus({ preventScroll: true })
                  }}
                />
              ) : null}
            </div>
          </FillingCard>
        </PortalContainerContext>
      </div>
    </>
  )
}
