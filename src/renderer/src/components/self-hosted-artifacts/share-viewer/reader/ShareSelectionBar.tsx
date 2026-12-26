import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { CommentIcon } from '@/components/markdown-reader/notes/CommentIcon'
import { Copy, TextCursorInput } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { captureShareCommentSelection, ShareCommentPage } from '../share-comment-anchors'
import { useShareCommentPlacements } from '../ShareCommentPlacements'
import { useShareComments, type ShareCommentDraft } from '../share-viewer-comments-state'
import { copyShareText } from './copy-share-text'
import { ShareMoveHint } from './ShareDraftCard'
import { BELOW_BAR } from './share-reading-layout'

/** What the bar needs below the last selected line. */
const ROOM = 68
const SETTLE_MS = 200

type Selected = { draft: ShareCommentDraft | null; range: Range; text: string }

function readSelection(body: HTMLElement): Selected | null {
  const selection = window.getSelection()
  const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
  const text = selection?.toString() ?? ''
  if (!range || range.collapsed || !text.trim() || !range.intersectsNode(body)) {
    return null
  }
  const anchor = range.commonAncestorContainer
  const element = anchor instanceof Element ? anchor : anchor.parentElement
  return element?.closest('[data-share-comment-chrome], .share-comment-form')
    ? null
    : { draft: captureShareCommentSelection(new ShareCommentPage(body), range), range, text }
}

function placeBelow(body: HTMLElement, range: Range): { top: number; end: number } | null {
  const lines = [...range.getClientRects()].filter(({ width }) => width > 0)
  const last = lines.at(-1)
  if (!last) {
    return null
  }
  // Selected upwards from below the window: at the last line that is in it.
  const end =
    last.bottom > window.innerHeight
      ? (lines.findLast(({ bottom }) => bottom < window.innerHeight - ROOM) ?? last)
      : last
  const from = body.getBoundingClientRect()
  return { top: Math.max(end.bottom - from.top + 8, BELOW_BAR), end: end.right - from.left }
}

/** A comment on more than this is about no text in particular. */
const LONGEST = 10_000

/** Below text that was selected: write a comment on it, or copy it. */
export function ShareSelectionBar({
  bodyRef,
  onStart
}: {
  bodyRef: RefObject<HTMLDivElement | null>
  onStart: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const { available, draft, moving, startDraft } = useShareComments()
  // Its place is that of the lines, which move when the text is laid out again.
  const placements = useShareCommentPlacements()
  const [selected, setSelected] = useState<Selected | null>(null)
  const [place, setPlace] = useState<{ top: number; end: number } | null>(null)
  const bar = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (draft) {
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let isDragging = false
    let isPressing = false
    const read = (): void => setSelected(bodyRef.current && readSelection(bodyRef.current))
    const settle = (): void => {
      clearTimeout(timer)
      timer = isDragging ? undefined : setTimeout(read, SETTLE_MS)
    }
    const onSelection = (): void => {
      // A phone drops the selection as the bar is pressed.
      if (!isPressing) {
        setSelected(null)
        settle()
      }
    }
    const onDown = ({ target, pointerType }: PointerEvent): void => {
      isPressing = target instanceof Node && bar.current?.contains(target) === true
      isDragging = !isPressing && pointerType === 'mouse'
    }
    const onUp = (): void => {
      if (isDragging) {
        isDragging = false
        settle()
      }
    }
    document.addEventListener('selectionchange', onSelection)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onUp, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', onSelection)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onUp, true)
    }
  }, [bodyRef, draft])

  useLayoutEffect(() => {
    const body = bodyRef.current
    setPlace(body && selected ? placeBelow(body, selected.range) : null)
  }, [bodyRef, selected, placements])

  useEffect(() => {
    if (place) {
      bar.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [place])

  const isTooLong = selected !== null && selected.text.length > LONGEST
  const target = isTooLong ? null : (selected?.draft ?? null)
  if (!selected || !place || draft || (moving && !target && !isTooLong)) {
    // Once there is a new text for it, this is out of the way.
    return <ShareMoveHint />
  }
  return (
    <div className="share-selection" style={{ top: place.top }} data-share-comment-chrome="">
      {/* Gives way first, so that the bar never leaves the text on the right. */}
      <span style={{ width: Math.max(0, place.end - 100) }} />
      <div
        ref={bar}
        className="share-selection-bar"
        onMouseDown={(event) => event.preventDefault()}
      >
        {available && isTooLong ? (
          <span className="share-selection-note">
            {t('markdownReader.page.tooLong', 'Too much text to comment on')}
          </span>
        ) : null}
        {available && target ? (
          <button
            type="button"
            className="share-button"
            onClick={() => {
              startDraft(target)
              onStart()
              window.getSelection()?.removeAllRanges()
              setSelected(null)
            }}
          >
            {moving ? <TextCursorInput aria-hidden /> : <CommentIcon aria-hidden />}
            {moving
              ? t('markdownReader.page.moveHere', 'Move it here')
              : t('markdownReader.notes.write', 'Comment')}
          </button>
        ) : null}
        {moving ? null : (
          <button
            type="button"
            className="share-button"
            onClick={() => {
              void copyShareText(
                selected.text,
                t('markdownReader.page.copiedSelection', 'Copied'),
                t
              )
              window.getSelection()?.removeAllRanges()
              setSelected(null)
            }}
          >
            <Copy aria-hidden />
            {t('markdownReader.notes.copy', 'Copy')}
          </button>
        )}
      </div>
    </div>
  )
}
