import type React from 'react'
import { useSyncExternalStore } from 'react'
import { Minus, Plus, ZoomIn, ZoomOut } from 'lucide-react'
import { IMAGE_VIEWER_ZOOM_STEP } from '@/components/editor/viewer-viewport/image-viewer-zoom'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { PanZoomSize } from '../../../../shared/document-preview/pan-zoom-view'
import { EmbedIconButton } from '../EmbedBlockToolbar'
import { surfaceColor } from '../surface-color'
import type { BoardScene } from '../../../../shared/markdown-embed-blocks/board/board-picks'
import type { BoardView } from '../../../../shared/markdown-embed-blocks/board/board-view'

/** A drawing on its canvas, with what a file made of it needs. */
export type DrawnBoard = BoardScene & {
  view: BoardView
  markup: string
  size: PanZoomSize
  title: string
  /** The text of the fence the drawing was written as. */
  source: string | undefined
  paper: string | null
  mermaid: boolean
}

/** The page under the drawing, which a picture of it needs to look the same. */
export const boardBackground = ({ root, paper }: DrawnBoard): string | null => {
  const shadow = root.getRootNode()
  return paper ?? (shadow instanceof ShadowRoot ? (surfaceColor(shadow.host) ?? null) : null)
}

export const boardFileName = (title: string, extension: string): string =>
  `${title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'board'}.${extension}`

export function ToolDivider(): React.JSX.Element {
  return <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
}

/** The same in what fills the window, with a button of its own for all of it. */
export function FillingZoomControls({ view }: { view: BoardView }): React.JSX.Element {
  const t = useTranslate()
  const percent = useSyncExternalStore(view.subscribe, view.percent)
  const canZoomIn = useSyncExternalStore(view.subscribe, view.canZoomIn)
  const canZoomOut = useSyncExternalStore(view.subscribe, view.canZoomOut)
  return (
    <>
      <EmbedIconButton
        label={t('auto.components.editor.PanZoomImageDialog.zoomOut', 'Zoom out')}
        disabled={!canZoomOut}
        onClick={() => view.zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP)}
      >
        <Minus className="size-4" />
      </EmbedIconButton>
      <span className="w-10 text-center text-xs font-medium tabular-nums">{percent}%</span>
      <EmbedIconButton
        label={t('auto.components.editor.PanZoomImageDialog.zoomIn', 'Zoom in')}
        disabled={!canZoomIn}
        onClick={() => view.zoomBy(IMAGE_VIEWER_ZOOM_STEP)}
      >
        <Plus className="size-4" />
      </EmbedIconButton>
      <ToolDivider />
      <Button type="button" variant="ghost" size="xs" onClick={view.fit}>
        {t('markdownEmbedBlocks.fitWindow', 'Fit window')}
      </Button>
    </>
  )
}

export function BoardZoomControls({ view }: { view: BoardView }): React.JSX.Element {
  const t = useTranslate()
  const percent = useSyncExternalStore(view.subscribe, view.percent)
  const canZoomIn = useSyncExternalStore(view.subscribe, view.canZoomIn)
  const canZoomOut = useSyncExternalStore(view.subscribe, view.canZoomOut)
  return (
    <>
      <EmbedIconButton
        label={t('auto.components.editor.PanZoomImageDialog.zoomOut', 'Zoom out')}
        disabled={!canZoomOut}
        onClick={() => view.zoomBy(1 / IMAGE_VIEWER_ZOOM_STEP)}
      >
        <ZoomOut className="size-3.5" />
      </EmbedIconButton>
      <EmbedIconButton
        label={t('markdownEmbedBlocks.fitBoard', 'Fit')}
        size="xs"
        className="w-12"
        onClick={view.fit}
      >
        <span className="tabular-nums">{percent}%</span>
      </EmbedIconButton>
      <EmbedIconButton
        label={t('auto.components.editor.PanZoomImageDialog.zoomIn', 'Zoom in')}
        disabled={!canZoomIn}
        onClick={() => view.zoomBy(IMAGE_VIEWER_ZOOM_STEP)}
      >
        <ZoomIn className="size-3.5" />
      </EmbedIconButton>
    </>
  )
}
