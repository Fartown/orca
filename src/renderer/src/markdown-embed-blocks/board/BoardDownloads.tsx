import React, { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { MENU_SURFACE_CLASS } from '@/components/ui/menu-surface'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { toCodeClipboardText } from '@/lib/clipboard/clipboard-line-endings'
import {
  drawingMarkup,
  standaloneDrawing
} from '../../../../shared/markdown-embed-blocks/board/board-picture'
import {
  copyPicture,
  copyWords,
  downloadMarkup,
  downloadPicture,
  type BoardOutcome
} from './board-export'
import { BoardOutcomeNote } from './BoardOutcomeNote'
import { boardBackground, boardFileName, type DrawnBoard } from './BoardTools'
import { useBoardKeys } from './use-board-keys'

const GAP = 4
/** The menu as wide as `w-44`, and what it needs under its button before it opens upwards. */
const ROOM = { width: 176, height: 200 }
const DONE_MS = 1_500

/**
 * What a whole board can be taken away as. It is a popover of its own: with the app's menu, readers
 * of a shared page would load five times the canvas's own code.
 */
export function BoardDownloads({ board }: { board: DrawnBoard }): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [running, setRunning] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<BoardOutcome | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    // It stays where it opened, which is wrong once the page under it has moved.
    const close = (): void => menuRef.current?.hidePopover()
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  useEffect(() => {
    if (outcome !== 'copied' && outcome !== 'downloaded') {
      return
    }
    const timer = window.setTimeout(() => menuRef.current?.hidePopover(), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [outcome])

  // Asked of the menu itself: `open` follows a moment after it opens.
  useBoardKeys(true, ({ key }) => {
    const menu = key === 'Escape' && menuRef.current?.matches(':popover-open') && menuRef.current
    return menu ? () => menu.hidePopover() : undefined
  })

  const placeMenu = (event: React.ToggleEvent<HTMLDivElement>): void => {
    if (event.newState !== 'open' || !buttonRef.current) {
      return
    }
    setOutcome(null)
    const { left, top, bottom } = buttonRef.current.getBoundingClientRect()
    const below = window.innerHeight - bottom >= ROOM.height
    const { style } = event.currentTarget
    style.left = `${Math.min(left, window.innerWidth - ROOM.width - GAP)}px`
    style.top = below ? `${bottom + GAP}px` : 'auto'
    style.bottom = below ? 'auto' : `${window.innerHeight - top + GAP}px`
  }

  const wholeBoard = () => ({
    picture: () => ({ drawing: standaloneDrawing(board.root), size: board.size }),
    background: boardBackground(board),
    name: boardFileName(board.title, 'png')
  })
  const { source } = board
  const actions: { label: string; act: () => Promise<BoardOutcome> }[] = [
    {
      label: t('markdownEmbedBlocks.downloadAs', 'Download as {{format}}', { format: 'PNG' }),
      act: () => downloadPicture(wholeBoard())
    },
    {
      label: t('markdownEmbedBlocks.downloadAs', 'Download as {{format}}', { format: 'SVG' }),
      act: () =>
        // A file keeps everything it came with; only a Mermaid diagram exists nowhere but on screen.
        downloadMarkup(boardFileName(board.title, 'svg'), () =>
          board.mermaid ? drawingMarkup(standaloneDrawing(board.root)) : board.markup
        )
    },
    {
      label: t('markdownEmbedBlocks.copyPicture', 'Copy image'),
      act: () => copyPicture(wholeBoard())
    }
  ]
  if (source !== undefined) {
    actions.push({
      label: t('markdownEmbedBlocks.copySource', 'Copy source'),
      act: () => copyWords(toCodeClipboardText(source))
    })
  }
  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        size="xs"
        popoverTarget={id}
        aria-expanded={open}
      >
        <Download className="size-3.5" />
        {t('markdownEmbedBlocks.download', 'Download')}
        <ChevronDown className="size-3 text-muted-foreground" />
      </Button>
      <div
        ref={menuRef}
        id={id}
        popover="auto"
        data-board-menu=""
        onBeforeToggle={placeMenu}
        onToggle={(event) => setOpen(event.newState === 'open')}
        className={cn(MENU_SURFACE_CLASS, 'pointer-events-auto fixed inset-auto m-0 w-44')}
      >
        {actions.map(({ label, act }) => (
          <Button
            key={label}
            type="button"
            variant="ghost"
            size="xs"
            className="w-full justify-start font-normal"
            onClick={() => {
              setOutcome(null)
              setRunning(label)
              void act().then((ended) => {
                setRunning(null)
                setOutcome(ended)
              })
            }}
          >
            {label}
            {running === label ? <LoadingSpinner className="ml-auto size-3" /> : null}
          </Button>
        ))}
        {outcome ? <BoardOutcomeNote outcome={outcome} className="px-2 pt-1.5 pb-0.5" /> : null}
      </div>
    </>
  )
}
