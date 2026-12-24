import type React from 'react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Check, Code, Download, ZoomIn, ZoomOut } from 'lucide-react'
import { IMAGE_VIEWER_ZOOM_STEP } from '@/components/editor/viewer-viewport/image-viewer-zoom'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { PanZoomSize } from '../../../../shared/document-preview/pan-zoom-view'
import { surfaceColor } from '../surface-color'
import { downloadFile, drawingMarkup, picturePng, standaloneDrawing } from './board-export'
import type { BoardScene } from './board-picks'
import type { BoardView } from './board-view'

/** A drawing on its canvas, with what a file made of it needs. */
export type DrawnBoard = BoardScene & {
  view: BoardView
  markup: string
  size: PanZoomSize
  title: string
  paper: string | null
  mermaid: boolean
}

const COPIED_MS = 1_500

/** The page under the drawing, which a picture of it needs to look the same. */
export const boardBackground = ({ root, paper }: DrawnBoard): string | null => {
  const shadow = root.getRootNode()
  return paper ?? (shadow instanceof ShadowRoot ? (surfaceColor(shadow.host) ?? null) : null)
}

export const boardFileName = (title: string, extension: string): string =>
  `${title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'board'}.${extension}`

/** True for a moment after `mark`, for a button to say it worked. */
export function useMoment(): [on: boolean, mark: () => void] {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!on) {
      return
    }
    const timer = window.setTimeout(() => setOn(false), COPIED_MS)
    return () => window.clearTimeout(timer)
  }, [on])
  return [on, () => setOn(true)]
}

export function ToolDivider(): React.JSX.Element {
  return <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
}

export function BoardZoomControls({ view }: { view: BoardView }): React.JSX.Element {
  const t = useTranslate()
  const percent = useSyncExternalStore(view.subscribe, view.percent)
  const canZoomIn = useSyncExternalStore(view.subscribe, view.canZoomIn)
  const canZoomOut = useSyncExternalStore(view.subscribe, view.canZoomOut)
  const zoomOutLabel = t('auto.components.editor.PanZoomImageDialog.zoomOut', 'Zoom out')
  const zoomInLabel = t('auto.components.editor.PanZoomImageDialog.zoomIn', 'Zoom in')
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={zoomOutLabel}
        title={zoomOutLabel}
        disabled={!canZoomOut}
        onClick={() => view.zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP)}
      >
        <ZoomOut className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="w-12 px-0 tabular-nums"
        title={t('markdownEmbedBlocks.fitBoard', 'Fit')}
        onClick={view.fit}
      >
        {percent}%
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={zoomInLabel}
        title={zoomInLabel}
        disabled={!canZoomIn}
        onClick={() => view.zoomBy(IMAGE_VIEWER_ZOOM_STEP)}
      >
        <ZoomIn className="size-3.5" />
      </Button>
    </>
  )
}

/** Two buttons and no menu: a menu would bring the shared page five times the canvas's own code. */
export function BoardDownloads({ board }: { board: DrawnBoard }): React.JSX.Element {
  const t = useTranslate()
  const saves = {
    PNG: () =>
      void picturePng(
        { drawing: standaloneDrawing(board.root), size: board.size },
        boardBackground(board)
      ).then(
        (png) => downloadFile(boardFileName(board.title, 'png'), png),
        () => undefined
      ),
    SVG: () => {
      // A file keeps everything it came with; only a Mermaid diagram exists nowhere but on screen.
      const file = board.mermaid ? drawingMarkup(standaloneDrawing(board.root)) : board.markup
      downloadFile(boardFileName(board.title, 'svg'), new Blob([file], { type: 'image/svg+xml' }))
    }
  }
  return (
    <>
      {Object.entries(saves).map(([format, save]) => {
        const label = t('markdownEmbedBlocks.downloadAs', 'Download as {{format}}', { format })
        return (
          <Button
            key={format}
            type="button"
            variant="ghost"
            size="xs"
            aria-label={label}
            title={label}
            onClick={save}
          >
            <Download className="size-3.5" />
            {format}
          </Button>
        )
      })}
    </>
  )
}

export function CopySourceButton({ source }: { source: string }): React.JSX.Element {
  const t = useTranslate()
  const [copied, markCopied] = useMoment()
  const label = t('markdownEmbedBlocks.copySource', 'Copy source')
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      onClick={() =>
        void window.api.ui.writeClipboardText(source).then(markCopied, () => undefined)
      }
    >
      {copied ? <Check className="size-3.5" /> : <Code className="size-3.5" />}
    </Button>
  )
}
