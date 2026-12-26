import type React from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { onCanvas, pickCorners } from '../../../../shared/markdown-embed-blocks/board/board-outline'
import { boardPicture } from '../../../../shared/markdown-embed-blocks/board/board-picture'
import {
  pickedText,
  pickedThings,
  type BoardPick
} from '../../../../shared/markdown-embed-blocks/board/board-picks'
import { copyPicture, copyWords } from './board-export'
import { BoardOutcomeNote } from './BoardOutcomeNote'
import { boardBackground, boardFileName, type DrawnBoard } from './BoardTools'
import { isCommand, useBoardKeys } from './use-board-keys'
import { useBoardOutcome } from './use-board-outcome'

const GAP = 10
const EDGE = 8

/** The outline of a pick and what can be done with it, following the canvas as it moves. */
export function BoardSelection({
  board,
  pick
}: {
  board: DrawnBoard
  pick: BoardPick
}): React.JSX.Element {
  const t = useTranslate()
  const { root, view, title } = board
  const outlineRef = useRef<SVGPolygonElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const { outcome, run, clear } = useBoardOutcome()

  useLayoutEffect(() => {
    setText(pickedText(pick, board))
    clear()
  }, [board, clear, pick])

  useLayoutEffect(() => {
    const corners = pickCorners(pick, board)
    const follow = (): void => {
      const bar = barRef.current
      const points = onCanvas(corners, view.placement())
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
  }, [board, pick, view])

  const copyText = (): void => {
    if (text) {
      run('text', () => copyWords(text))
    }
  }
  const copyImage = (): void =>
    run('picture', () =>
      copyPicture({
        picture: () => boardPicture(root, pickedThings(pick, root)),
        background: boardBackground(board),
        name: boardFileName(title, 'png')
      })
    )

  useBoardKeys(true, (event) =>
    isCommand(event, 'c') && !(event.target instanceof HTMLInputElement)
      ? event.shiftKey
        ? copyImage
        : copyText
      : undefined
  )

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
        className="absolute top-0 left-0 flex w-max items-center gap-0.5 rounded-md border border-border bg-background p-0.5 shadow-xs pointer-coarse:[&_button]:h-10 pointer-coarse:[&_button]:px-3"
      >
        {text ? (
          <Button type="button" variant="ghost" size="xs" onClick={copyText}>
            {t('common.copy', 'Copy')}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="xs" onClick={copyImage}>
          {t('markdownEmbedBlocks.copyImage', 'Copy as image')}
        </Button>
        {outcome ? <BoardOutcomeNote outcome={outcome} className="px-1.5" /> : null}
      </div>
    </>
  )
}
