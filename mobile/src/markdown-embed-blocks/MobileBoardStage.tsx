import {
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type MouseEvent
} from 'react'
import {
  PAN_ZOOM_SURFACE_PADDING,
  type PanZoomPoint
} from '../../../src/shared/document-preview/pan-zoom-view'
import {
  drawInto,
  readBoardDrawing
} from '../../../src/shared/markdown-embed-blocks/board/board-drawing'
import { lazyBoardNodes } from '../../../src/shared/markdown-embed-blocks/board/board-nodes'
import { boardPaper } from '../../../src/shared/markdown-embed-blocks/board/board-paper'
import {
  pickAround,
  pickAt,
  pickedThings,
  type BoardPick,
  type BoardScene
} from '../../../src/shared/markdown-embed-blocks/board/board-picks'
import { markMissingPictures } from '../../../src/shared/markdown-embed-blocks/board/board-pictures'
import { followSectionTitles } from '../../../src/shared/markdown-embed-blocks/board/board-titles'
import {
  createBoardView,
  type BoardView
} from '../../../src/shared/markdown-embed-blocks/board/board-view'
import { drawnSvgSize } from '../../../src/shared/markdown-embed-blocks/svg-embed-source'
import { MarkdownLinkHandlerContext } from '../components/markdown/links/markdown-link-handler'
import type { MobilePanZoomImage } from '../files/media/presentation/MobilePanZoomImage'
import { useWindowSafeAreaInsets } from '../layout/side-safe-area'
import { useBackClaim } from '../navigation/use-back-claim'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { MobileBoardPick } from './MobileBoardPick'

export type MobileDrawnBoard = BoardScene & { view: BoardView }

const DOUBLE_TAP_MS = 300
const DOUBLE_TAP_ZOOM = 2.5
/** A finger covers more than the line or the small word it is meant for. */
const FINGER = 12
const AROUND: readonly PanZoomPoint[] = [
  { x: 0, y: 0 },
  { x: 0, y: -FINGER },
  { x: 0, y: FINGER },
  { x: -FINGER, y: 0 },
  { x: FINGER, y: 0 }
]

function pickUnder({ x, y }: PanZoomPoint, board: MobileDrawnBoard): BoardPick | null {
  const drawing = board.root.getRootNode()
  if (drawing instanceof ShadowRoot) {
    for (const step of AROUND) {
      const target = drawing.elementFromPoint(x + step.x, y + step.y)
      const pick = target && pickAt(target, board)
      if (pick) {
        return pick
      }
    }
  }
  return null
}

function webAddressOf(target: EventTarget | undefined): string | null {
  const link = target instanceof Element ? target.closest('a') : null
  const address = link?.getAttribute('href') ?? link?.getAttribute('xlink:href') ?? ''
  return /^(?:https?|mailto):/i.test(address) ? address : null
}

/** A drawing over the whole screen: fingers move it, a tap picks something out of it. */
export function MobileBoardStage({
  markup,
  label,
  upscale,
  insets,
  onLoad,
  onError
}: ComponentProps<typeof MobilePanZoomImage> & { markup: string }) {
  const dark = useMobileColorScheme() === 'dark'
  const statusBar = useWindowSafeAreaInsets().top
  const openLink = useContext(MarkdownLinkHandlerContext)
  const canvasRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const lastTap = useRef<{ at: number; point: PanZoomPoint; picked: BoardPick | null } | null>(null)
  const [board, setBoard] = useState<MobileDrawnBoard | null>(null)
  const [paper, setPaper] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const [picked, setPicked] = useState<BoardPick | null>(null)
  const size = useMemo(() => drawnSvgSize(markup), [markup])
  const settle = useEffectEvent((drawn: boolean) => (drawn ? onLoad : onError)?.())

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const layer = layerRef.current
    const root = readBoardDrawing(markup)
    settle(root !== null)
    if (!canvas || !layer || !root) {
      return
    }
    markMissingPictures(root)
    drawInto(layer, root)
    const view = createBoardView(
      canvas,
      layer,
      size,
      { view: null },
      { padding: PAN_ZOOM_SURFACE_PADDING, upscale }
    )
    view.setFilling(true)
    const stopTitles = followSectionTitles(root, view)
    const unsubscribe = view.subscribe(() => setZoomed(canvas.hasAttribute('data-zoomed')))
    setBoard({ root, view, nodes: lazyBoardNodes(markup) })
    return () => {
      unsubscribe()
      stopTitles()
      view.dispose()
      setBoard(null)
      setPicked(null)
    }
  }, [markup, size, upscale])
  useEffect(() => setPaper(board && boardPaper(board.root, markup, dark)), [board, dark, markup])

  useBackClaim(
    picked || zoomed
      ? () => {
          if (picked) {
            setPicked(null)
          } else {
            board?.view.fit()
          }
          return true
        }
      : null
  )

  const onTap = (event: MouseEvent): void => {
    if (!board || board.view.wasDragged()) {
      return
    }
    const address = webAddressOf(event.nativeEvent.composedPath()[0])
    if (address) {
      event.preventDefault()
      openLink(address)
      return
    }
    const point = { x: event.clientX, y: event.clientY }
    const last = lastTap.current
    if (
      last &&
      event.timeStamp - last.at < DOUBLE_TAP_MS &&
      Math.hypot(point.x - last.point.x, point.y - last.point.y) < 2 * FINGER
    ) {
      lastTap.current = null
      setPicked(last.picked)
      const actual = 1 / board.view.placement().scale
      if (zoomed) {
        board.view.fit()
      } else {
        board.view.zoomAt(actual > 1.5 ? actual : DOUBLE_TAP_ZOOM, point)
      }
      return
    }
    lastTap.current = { at: event.timeStamp, point, picked }
    const pick = pickUnder(point, board)
    // A tap on what is already picked goes on to what that belongs to.
    const again =
      pick && picked && pickedThings(picked, board.root).some((thing) => thing.contains(pick[0]))
    setPicked(again ? (pickAround(picked, board) ?? picked) : pick)
  }

  // The clock and the battery are in the colours of the app, and cannot be read on other paper.
  const top = paper ? statusBar : 0
  const place = {
    top: (insets?.top ?? 0) - top,
    right: insets?.right ?? 0,
    bottom: insets?.bottom ?? 0,
    left: insets?.left ?? 0
  }
  return (
    <div style={{ ...STAGE_STYLE, top, background: paper ?? undefined }}>
      {/* The drawing keeps clear of the buttons at rest, and goes under them once it is larger. */}
      <div ref={canvasRef} style={{ ...CANVAS_STYLE, ...place }} onClick={onTap}>
        <div
          ref={layerRef}
          role="img"
          aria-label={label}
          style={{ ...LAYER_STYLE, width: size.width, height: size.height }}
        />
        {board && picked ? (
          <MobileBoardPick board={board} pick={picked} paper={paper} bottom={place.bottom} />
        ) : null}
      </div>
    </div>
  )
}

const STAGE_STYLE: CSSProperties = { position: 'absolute', inset: 0, overflow: 'hidden' }
const CANVAS_STYLE: CSSProperties = {
  position: 'absolute',
  touchAction: 'none',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none'
}
const LAYER_STYLE: CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  transformOrigin: 'top left'
}
