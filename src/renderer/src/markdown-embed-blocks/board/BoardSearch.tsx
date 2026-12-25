import type React from 'react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { EmbedIconButton } from '../EmbedBlockToolbar'
import { readBoardTexts, textsWith, type BoardText } from './board-search'
import type { DrawnBoard } from './BoardTools'
import { useBoardKeys } from './use-board-keys'

/** Found text is brought at least this large on screen: a big board in one window is unreadable. */
const READABLE = 14

type Found = { query: string; texts: readonly BoardText[]; at: number }

const outlines = (texts: readonly BoardText[], scale: number): string =>
  texts
    .map(({ box }) => box(scale))
    .map(({ x, y, width, height }) => `M${x} ${y}h${width}v${height}h${-width}z`)
    .join('')

/** Finds what is written on a board: marks every match and goes from one to the next. */
export function BoardSearch({
  board,
  asked,
  onClose
}: {
  board: DrawnBoard
  /** Counts the times the reader asked for it; asking again starts the query over. */
  asked: number
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { view } = board
  const inputRef = useRef<HTMLInputElement>(null)
  const marksRef = useRef<SVGGElement>(null)
  const written = useRef<BoardText[] | null>(null)
  const [found, setFound] = useState<Found>({ query: '', texts: [], at: -1 })
  const { query, texts, at } = found
  const scale = useSyncExternalStore(view.subscribe, () => view.placement().scale)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [asked])

  useLayoutEffect(() => {
    const follow = (): void => {
      const { scale, x, y } = view.placement()
      marksRef.current?.setAttribute('transform', `translate(${x} ${y}) scale(${scale})`)
    }
    follow()
    return view.subscribe(follow)
  }, [view])

  const search = (next: string): void => {
    const texts = written.current ?? readBoardTexts(board)
    written.current = texts
    setFound({ query: next, texts: textsWith(texts, next), at: -1 })
  }
  const go = (step: 1 | -1): void => {
    const next = at < 0 && step < 0 ? texts.length - 1 : (at + step + texts.length) % texts.length
    const text = texts.at(next)
    if (text) {
      setFound({ ...found, at: next })
      const { x, y, width, height } = text.box(scale)
      const middle = { x: x + width / 2, y: y + height / 2 }
      view.centerOn(middle, text.fontSize === null ? scale : READABLE / text.fontSize)
    }
  }
  useBoardKeys(true, (event) => {
    if (event.target !== inputRef.current) {
      return undefined
    }
    const keys: Record<string, () => void> = {
      Enter: () => go(event.shiftKey ? -1 : 1),
      Escape: onClose
    }
    return keys[event.key]
  })

  const label = t('markdownEmbedBlocks.findOnBoard', 'Find on this board')
  const current = at < 0 ? undefined : texts[at]
  return (
    <>
      <svg
        aria-hidden
        data-board-matches={texts.length}
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
      >
        <g ref={marksRef} strokeWidth={2} strokeLinejoin="round">
          <path
            d={outlines(texts, scale)}
            vectorEffect="non-scaling-stroke"
            className="fill-search-match/20 stroke-search-match"
          />
          {current ? (
            <path
              data-board-match=""
              d={outlines([current], scale)}
              strokeWidth={3}
              vectorEffect="non-scaling-stroke"
              className="fill-(--markdown-search-match-active)/20 stroke-(--markdown-search-match-active)"
            />
          ) : null}
        </g>
      </svg>
      <div
        role="search"
        data-board-search=""
        className="absolute top-2 right-2 flex items-center gap-0.5 rounded-md border border-border bg-background p-1 shadow-xs max-md:pointer-coarse:left-2 pointer-coarse:[&_button]:size-10 pointer-coarse:[&_input]:h-10 pointer-coarse:[&_input]:text-base"
      >
        <Input
          ref={inputRef}
          value={query}
          onChange={(event) => search(event.target.value)}
          density="compact"
          focusFeedback="border"
          aria-label={label}
          placeholder={label}
          className="w-48 max-md:pointer-coarse:w-auto max-md:pointer-coarse:min-w-0 max-md:pointer-coarse:flex-1"
        />
        <span
          role="status"
          className="min-w-12 px-1.5 text-center text-xs whitespace-nowrap text-muted-foreground tabular-nums"
        >
          {query && texts.length === 0
            ? t('auto.components.editor.MarkdownPreview.c5dc92cfe3', 'No results')
            : `${at + 1}/${texts.length}`}
        </span>
        <EmbedIconButton
          label={t('auto.components.editor.MarkdownPreview.1febd97f5c', 'Previous match')}
          disabled={texts.length === 0}
          onClick={() => go(-1)}
        >
          <ChevronUp className="size-3.5" />
        </EmbedIconButton>
        <EmbedIconButton
          label={t('auto.components.editor.MarkdownPreview.b42c41bd0d', 'Next match')}
          disabled={texts.length === 0}
          onClick={() => go(1)}
        >
          <ChevronDown className="size-3.5" />
        </EmbedIconButton>
        <EmbedIconButton
          label={t('auto.components.editor.MarkdownPreview.12052c639c', 'Close search')}
          onClick={onClose}
        >
          <X className="size-3.5" />
        </EmbedIconButton>
      </div>
    </>
  )
}
