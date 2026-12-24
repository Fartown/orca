import type React from 'react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { PanZoomPoint } from '../../../../shared/document-preview/pan-zoom-view'
import { boardElementText } from './board-elements'
import { boardElementPicture, downloadFile, picturePng } from './board-export'
import { readBoardNodeTexts } from './board-node-texts'
import { boardBackground, boardFileName, type DrawnBoard } from './BoardTools'

const GAP = 10
const EDGE = 8

type Told = 'copied' | 'downloaded' | 'failed'

/** The corners of an element in the drawing's own pixels, turned the way the element is. */
function cornersOf(element: SVGGraphicsElement, { root, view }: DrawnBoard): PanZoomPoint[] {
  const { x, y, width, height } = element.getBBox()
  const toScreen = element.getScreenCTM() ?? undefined
  const { left, top } = root.getBoundingClientRect()
  const { scale } = view.placement()
  return [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height]
  ].map((corner) => {
    const point = new DOMPoint(...corner).matrixTransform(toScreen)
    return { x: (point.x - left) / scale, y: (point.y - top) / scale }
  })
}

/** The outline of a picked element and what can be done with it, following the canvas as it moves. */
export function BoardSelection({
  board,
  element
}: {
  board: DrawnBoard
  element: SVGGraphicsElement
}): React.JSX.Element {
  const t = useTranslate()
  const { root, view, markup, title } = board
  const outlineRef = useRef<SVGPolygonElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const [told, setTold] = useState<Told | null>(null)

  useLayoutEffect(() => {
    setText(boardElementText(element, root, readBoardNodeTexts(markup)))
    setTold(null)
  }, [element, markup, root])

  useLayoutEffect(() => {
    const corners = cornersOf(element, board)
    const follow = (): void => {
      const bar = barRef.current
      const { scale, x, y } = view.placement()
      const points = corners.map((corner) => ({ x: corner.x * scale + x, y: corner.y * scale + y }))
      outlineRef.current?.setAttribute('points', points.map((at) => `${at.x},${at.y}`).join(' '))
      const canvas = bar?.offsetParent
      if (!bar || !canvas) {
        return
      }
      const xs = points.map((at) => at.x)
      const ys = points.map((at) => at.y)
      const above = Math.min(...ys) - GAP - bar.offsetHeight
      const left = (Math.min(...xs) + Math.max(...xs) - bar.offsetWidth) / 2
      const top = above >= EDGE ? above : Math.max(...ys) + GAP
      const within = (at: number, room: number): number => Math.max(EDGE, Math.min(at, room - EDGE))
      bar.style.transform = `translate(${within(left, canvas.clientWidth - bar.offsetWidth)}px, ${within(top, canvas.clientHeight - bar.offsetHeight)}px)`
    }
    follow()
    const resized = new ResizeObserver(follow)
    if (barRef.current) {
      resized.observe(barRef.current)
    }
    const unsubscribe = view.subscribe(follow)
    return () => {
      resized.disconnect()
      unsubscribe()
    }
  }, [board, element, view])

  const copyText = (): void => {
    if (text) {
      void window.api.ui.writeClipboardText(text).then(
        () => setTold('copied'),
        () => setTold('failed')
      )
    }
  }
  const copyImage = async (): Promise<void> => {
    try {
      const png = await picturePng(boardElementPicture(root, element), boardBackground(board))
      try {
        await window.api.ui.writeClipboardImage(png)
        setTold('copied')
      } catch {
        // A page without https may not put pictures on the clipboard, but it can hand over a file.
        downloadFile(boardFileName(title, 'png'), png)
        setTold('downloaded')
      }
    } catch {
      setTold('failed')
    }
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
      event.preventDefault()
      if (event.shiftKey) {
        void copyImage()
      } else {
        copyText()
      }
    }
  })
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const messages: Record<Told, string> = {
    copied: t('markdownEmbedBlocks.copied', 'Copied'),
    downloaded: t(
      'markdownEmbedBlocks.imageDownloaded',
      'This page cannot copy images, so it was downloaded'
    ),
    failed: t('markdownEmbedBlocks.copyFailed', 'Could not copy')
  }
  return (
    <>
      <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
        <polygon
          ref={outlineRef}
          data-board-outline=""
          className="fill-none stroke-media-note-ring stroke-2"
        />
      </svg>
      <div
        ref={barRef}
        data-board-actions=""
        className="absolute top-0 left-0 flex w-max items-center gap-0.5 rounded-md border border-border bg-background p-0.5 shadow-xs"
      >
        {text ? (
          <Button type="button" variant="ghost" size="xs" onClick={copyText}>
            {t('markdownEmbedBlocks.copyText', 'Copy')}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="xs" onClick={() => void copyImage()}>
          {t('markdownEmbedBlocks.copyImage', 'Copy as image')}
        </Button>
        {told ? (
          <span role="status" className="px-1.5 text-xs text-muted-foreground">
            {messages[told]}
          </span>
        ) : null}
      </div>
    </>
  )
}
