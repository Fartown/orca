import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Search } from 'lucide-react'
import { IMAGE_VIEWER_ZOOM_STEP } from '@/components/editor/viewer-viewport/image-viewer-zoom'
import { Button } from '@/components/ui/button'
import { PortalContainerContext } from '@/components/ui/portal-container-context'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { cn } from '@/lib/class-names'
import {
  mermaidSvgHasAuthoredLabelColors,
  readableMermaidLabels
} from '../../../../shared/document-preview/mermaid-diagram'
import type { PanZoomSize } from '../../../../shared/document-preview/pan-zoom-view'
import { EmbedBlockToolbar, EmbedIconButton } from '../EmbedBlockToolbar'
import { FillingHeader } from '../FillingHeader'
import { useDocumentDarkMode } from '../use-document-dark-mode'
import { useFillingWindow } from '../use-filling-window'
import {
  drawInto,
  readBoardDrawing
} from '../../../../shared/markdown-embed-blocks/board/board-drawing'
import {
  readBoardNodes,
  type BoardNodes
} from '../../../../shared/markdown-embed-blocks/board/board-nodes'
import { boardPaper } from '../../../../shared/markdown-embed-blocks/board/board-paper'
import {
  pickAround,
  pickAt,
  pickedThings,
  type BoardPick,
  type BoardScene
} from '../../../../shared/markdown-embed-blocks/board/board-picks'
import { markMissingPictures } from '../../../../shared/markdown-embed-blocks/board/board-pictures'
import {
  createBoardView,
  type BoardMemory,
  type BoardView
} from '../../../../shared/markdown-embed-blocks/board/board-view'
import { BoardDownloads } from './BoardDownloads'
import { BoardSearch } from './BoardSearch'
import { BoardSelection } from './BoardSelection'
import { BoardZoomControls, ToolDivider } from './BoardTools'
import { followBoardWheel } from './board-wheel'
import { isCommand, useBoardKeys } from './use-board-keys'

export type BoardProps = {
  markup: string
  size: PanZoomSize
  title: string
  /** The text of the fence the drawing was written as, offered for copying. */
  source?: string
  /** Mermaid diagrams take their colours from the page. */
  mermaid: boolean
  memory: BoardMemory
}

type Drawn = BoardScene & { view: BoardView }

function openDrawingLink(link: Element): void {
  const address = link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? ''
  const url = address.startsWith('#') ? null : URL.parse(address, document.baseURI)
  if (url && /^(?:https?|mailto):$/.test(url.protocol)) {
    openAppHttpLink(url.href)
  }
}

/** A drawing the reader can zoom and move in the document, and open to pick things from. */
export function Board({
  markup,
  size,
  title,
  source,
  mermaid,
  memory
}: BoardProps): React.JSX.Element {
  const t = useTranslate()
  const dark = useDocumentDarkMode()
  const canvasRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const pickedBefore = useRef<BoardPick | null>(null)
  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  const [drawn, setDrawn] = useState<Drawn | null>(null)
  const [paper, setPaper] = useState<string | null>(null)
  const [filling, setFilling] = useState(false)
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
    drawInto(layer, root)
    const view = createBoardView(canvas, layer, size, memory)
    // Read with the first pick: most boards are only looked at.
    let nodes: BoardNodes | undefined
    setDrawn({ root, view, nodes: () => (nodes ??= readBoardNodes(markup)) })
    return () => {
      view.dispose()
      layer.shadowRoot?.replaceChildren()
      setDrawn(null)
      setPicked(null)
    }
  }, [markup, memory, size])

  useLayoutEffect(() => {
    if (!drawn) {
      return
    }
    if (!mermaid) {
      setPaper(boardPaper(drawn.root, markup, dark))
    } else if (mermaidSvgHasAuthoredLabelColors(markup)) {
      readableMermaidLabels(drawn.root)
    }
  }, [dark, drawn, markup, mermaid])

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
      expandRef.current?.focus({ preventScroll: true })
    }
  }, [filling, surface])
  // After the canvas has its new size.
  useLayoutEffect(() => drawn?.view.setFilling(filling), [drawn, filling])
  useEffect(
    () =>
      filling && drawn && canvasRef.current
        ? followBoardWheel(canvasRef.current, drawn.view)
        : undefined,
    [drawn, filling]
  )

  const fill = (fills: boolean): void => {
    setFilling(fills)
    setSearching(0)
  }

  const zoom = {
    in: () => drawn?.view.zoomBy(IMAGE_VIEWER_ZOOM_STEP),
    out: () => drawn?.view.zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP),
    reset: () => drawn?.view.fit()
  }
  const zoomKeys: Record<string, () => void> = {
    '+': zoom.in,
    '=': zoom.in,
    '-': zoom.out,
    '0': zoom.reset
  }
  useFillingWindow(surface, filling, {
    close: () => fill(false),
    zoom: (direction) => zoom[direction]()
  })
  useBoardKeys(filling, (event) => {
    if (event.key === 'Escape') {
      if (surface?.querySelector(':popover-open')) {
        return undefined
      }
      return picked ? () => setPicked(null) : searching ? () => setSearching(0) : () => fill(false)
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

  const onClick = (event: React.MouseEvent): void => {
    const target = event.nativeEvent.composedPath()[0]
    if (!drawn || drawn.view.wasDragged() || !(target instanceof Element)) {
      return
    }
    const link = target.closest('a')
    if (link) {
      event.preventDefault()
      openDrawingLink(link)
    } else if (!filling) {
      fill(true)
    } else if (event.detail > 1 && picked) {
      // Another double click goes on outwards from where the last one got.
      const before = pickedBefore.current ?? []
      const goesOn = pickedThings(before, drawn.root).some((thing) => thing.contains(picked[0]))
      const from = goesOn ? before : picked
      const wider = pickAround(from, drawn) ?? from
      pickedBefore.current = wider
      setPicked(wider)
    } else {
      pickedBefore.current = picked
      setPicked(pickAt(target, drawn))
    }
  }

  const board = useMemo(
    () => drawn && { ...drawn, markup, size, title, source, paper, mermaid },
    [drawn, markup, mermaid, paper, size, source, title]
  )
  return (
    <>
      {/* A finger opens the board to work on it; only a pointer that hovers gets tools in the page. */}
      <div className="hidden can-hover:contents">
        <EmbedBlockToolbar>
          <Button
            ref={expandRef}
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => fill(true)}
          >
            <Maximize2 className="size-3.5" />
            {t('markdownEmbedBlocks.fullScreen', 'Full screen')}
          </Button>
          {board ? (
            <>
              <ToolDivider />
              <BoardDownloads board={board} />
              <ToolDivider />
              <BoardZoomControls view={board.view} />
            </>
          ) : null}
        </EmbedBlockToolbar>
      </div>
      <div
        ref={setSurface}
        popover="manual"
        tabIndex={-1}
        data-board={drawn ? 'drawn' : 'empty'}
        {...(filling
          ? { role: 'dialog', 'aria-modal': true, 'aria-label': title, 'data-state': 'open' }
          : {})}
        className={cn(
          'm-0 border-0 p-0 text-inherit outline-none',
          filling
            ? 'fixed inset-0 flex h-dvh max-h-none w-dvw max-w-none flex-col overflow-hidden bg-background [-webkit-app-region:no-drag]'
            : 'absolute! inset-0! block! size-auto max-h-none max-w-none overflow-hidden rounded-md bg-transparent ring-1 ring-transparent transition-shadow group-hover/embed:ring-ring group-data-[pointed]/embed:ring-ring'
        )}
      >
        <PortalContainerContext value={surface}>
          {filling ? (
            <FillingHeader title={title} onExit={() => fill(false)}>
              {board ? (
                <div className="flex shrink-0 items-center gap-0.5">
                  <BoardDownloads board={board} />
                  <ToolDivider />
                  <EmbedIconButton
                    label={t('common.search', 'Search')}
                    aria-pressed={searching > 0}
                    className="aria-pressed:bg-accent"
                    onClick={() => setSearching((times) => (times > 0 ? 0 : 1))}
                  >
                    <Search className="size-3.5" />
                  </EmbedIconButton>
                  <ToolDivider />
                  <BoardZoomControls view={board.view} />
                </div>
              ) : null}
            </FillingHeader>
          ) : null}
          <div className={cn('relative', filling ? 'min-h-0 flex-1' : 'size-full')}>
            <div
              ref={canvasRef}
              style={{ backgroundColor: paper ?? undefined }}
              className={cn(
                'absolute inset-0 overflow-hidden select-none data-dragging:cursor-grabbing',
                !filling && 'cursor-zoom-in data-zoomed:cursor-grab'
              )}
              onClick={onClick}
            >
              <div
                ref={layerRef}
                className={cn('absolute top-0 left-0 block origin-top-left', mermaid && 'pele')}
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
        </PortalContainerContext>
      </div>
    </>
  )
}
