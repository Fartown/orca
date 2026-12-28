import { useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { firstRowOf } from '@/markdown-embed-blocks/first-row-of'
import { BLOCK_POINTED_EVENT } from '@/markdown-embed-blocks/use-pointed-block'
import { onReading } from '../contents/use-active-heading'
import { useReaderSession, useReaderSnapshot } from '../reader-session'
import { CommentCount } from './CommentCount'
import { noteGroup } from './notes-in-order'
import { CommentIcon } from './CommentIcon'

type Box = { top: number; left: number; width: number; height: number }
type Drawn = { bubbles: { top: number; ids: string[] }[]; outline: Box | null }

const NOTHING: Drawn = { bubbles: [], outline: null }
const HEIGHT = 28
/** Two that are nearer than this are one. */
const GAP = 24

/**
 * On the right of the text, level with what they are on: the notes that wait, and for the block that
 * is pointed at a button for a new one. A layer of its own, so that no note ever moves the text.
 */
export function NoteBubbles({
  onAdd
}: {
  /** Writes a note on a whole block; none where only selected text can have one. */
  onAdd?: (block: HTMLElement) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const session = useReaderSession()
  const view = useReaderSnapshot((snapshot) => snapshot.view)
  const activeId = useReaderSnapshot((snapshot) => snapshot.activeNoteId)
  const listedId = useReaderSnapshot((snapshot) => snapshot.listedNoteId)
  const markedId = listedId ?? activeId
  const [drawn, setDrawn] = useState<Drawn>(NOTHING)
  const [pointed, setPointed] = useState<{ block: HTMLElement; top: number } | null>(null)
  const layer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!view?.notes) {
      setDrawn(NOTHING)
      return
    }
    const { notes, states, rectOf, outlineOf } = view.notes
    return onReading(view, () => {
      const { scroller } = view
      const from = scroller.getBoundingClientRect()
      const down = scroller.scrollTop - from.top
      const places = notes
        .filter((note) => noteGroup(note, states.get(note.id)) === 'open')
        .flatMap((note) => {
          const rect = rectOf(note)
          return rect
            ? [{ id: note.id, top: rect.top + down + (Math.min(rect.height, HEIGHT) - HEIGHT) / 2 }]
            : []
        })
        .sort((a, b) => a.top - b.top)
      const bubbles: Drawn['bubbles'] = []
      for (const { id, top } of places) {
        const last = bubbles.at(-1)
        if (last && top - last.top < GAP) {
          last.ids.push(id)
        } else {
          bubbles.push({ top: Math.round(top), ids: [id] })
        }
      }
      const active = notes.find((note) => note.id === markedId)
      const box = active ? outlineOf(active) : null
      const outline = box && {
        top: box.top + down,
        left: box.left - from.left + scroller.scrollLeft,
        width: box.width,
        height: box.height
      }
      const next: Drawn = { bubbles, outline }
      setDrawn((prior) => (JSON.stringify(prior) === JSON.stringify(next) ? prior : next))
    })
  }, [view, markedId])

  const canAdd = onAdd !== undefined && view?.notes != null
  useEffect(() => {
    if (!view || !canAdd) {
      setPointed(null)
      return
    }
    const { scroller } = view
    const onMove = ({ target, clientY, buttons }: PointerEvent): void => {
      if (!(target instanceof Element) || layer.current?.contains(target) || buttons !== 0) {
        return
      }
      const block = target.closest<HTMLElement>('[data-annotation-block-key]')
      setPointed((prior) => {
        if (!block) {
          // Still level with it, on the way to its button.
          const rect = prior?.block.getBoundingClientRect()
          return rect && clientY >= rect.top && clientY <= rect.bottom ? prior : null
        }
        if (prior?.block === block) {
          return prior
        }
        const top = firstRowOf(block).top - scroller.getBoundingClientRect().top
        return { block, top: top + scroller.scrollTop }
      })
    }
    const onLeave = (): void => setPointed(null)
    scroller.addEventListener('pointermove', onMove, { passive: true })
    scroller.addEventListener(BLOCK_POINTED_EVENT, onMove)
    scroller.addEventListener('pointerleave', onLeave)
    return () => {
      scroller.removeEventListener('pointermove', onMove)
      scroller.removeEventListener(BLOCK_POINTED_EVENT, onMove)
      scroller.removeEventListener('pointerleave', onLeave)
    }
  }, [view, canAdd])

  if (!view?.notes) {
    return null
  }
  const isTaken =
    pointed !== null && drawn.bubbles.some(({ top }) => Math.abs(top - pointed.top) < HEIGHT)
  return (
    <div ref={layer} className="markdown-reader-bubbles" data-orca-export-hide="true">
      {drawn.outline ? <div className="markdown-reader-outline" style={drawn.outline} /> : null}
      {drawn.bubbles.map(({ top, ids }) => (
        <button
          key={ids[0]}
          type="button"
          className={
            listedId && ids.includes(listedId)
              ? 'markdown-reader-bubble is-active'
              : 'markdown-reader-bubble'
          }
          style={{ top }}
          aria-label={t('markdownReader.openNotes', '{{count}} open comments', {
            count: ids.length,
            defaultValue_one: '{{count}} open comment'
          })}
          onClick={() => {
            const at = markedId ? ids.indexOf(markedId) : -1
            session?.showNote(ids[(at + 1) % ids.length]!)
          }}
        >
          {ids.length > 1 ? <CommentCount count={ids.length} /> : <CommentIcon aria-hidden />}
        </button>
      ))}
      {pointed && onAdd ? (
        <button
          type="button"
          className="markdown-reader-bubble is-add"
          style={{ top: pointed.top + (isTaken ? HEIGHT : 0) }}
          aria-label={t('markdownReader.notes.add', 'Comment on this block')}
          title={t('markdownReader.notes.add', 'Comment on this block')}
          // Keeps the selection, which the note then quotes.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onAdd(pointed.block)}
        >
          <Plus aria-hidden />
        </button>
      ) : null}
    </div>
  )
}
