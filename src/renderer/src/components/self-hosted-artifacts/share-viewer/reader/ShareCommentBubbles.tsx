import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { CommentIcon } from '@/components/markdown-reader/notes/CommentIcon'
import { Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { ArtifactShareComment } from '../../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { captureShareCommentBlock } from '../share-comment-anchors'
import { SHARE_COMMENT_BLOCK_SELECTOR } from '../share-comment-blocks'
import {
  shareCommentFoldedSummary,
  shareCommentPlacementElement,
  shareCommentRects,
  useShareCommentPlacements,
  type ShareCommentPlacements
} from '../ShareCommentPlacements'
import { useShareComments } from '../share-viewer-comments-state'
import { firstRowOf } from '@/markdown-embed-blocks/first-row-of'
import { BLOCK_POINTED_EVENT } from '@/markdown-embed-blocks/use-pointed-block'
import { CommentCount } from '@/components/markdown-reader/notes/CommentCount'

const SIZE = 28
const isTouch = window.matchMedia('(pointer: coarse)')

/** Two that are nearer than this are one. */
const GAP = 24

type Bubble = { top: number; comments: ArtifactShareComment[] }

type Pointed = {
  block: HTMLElement
  top: number
  /** By touch: how far to the left, beside the buttons in the frame of the block. */
  beside?: number
}

/** Next to the buttons a block has of its own, which "+" would cover on a phone. */
function besideButtons(
  block: HTMLElement,
  layer: HTMLElement | null
): Pick<Pointed, 'top' | 'beside'> | null {
  const buttons = [...block.querySelectorAll('[data-embed-toolbar] button')]
    .map((button) => button.getBoundingClientRect())
    .filter(({ width }) => width > 0)
  const last = buttons.toSorted((a, b) => a.left - b.left)[0]
  const from = layer?.getBoundingClientRect()
  return last && from
    ? { top: last.top - from.top + last.height / 2, beside: from.right - last.left }
    : null
}

function topsIn(body: HTMLElement, placements: ShareCommentPlacements): Map<string, number> {
  const from = body.getBoundingClientRect().top
  const tops = new Map<string, number>()
  for (const [id, placement] of placements) {
    const line =
      placement.kind === 'block' ? firstRowOf(placement.block) : shareCommentRects(placement)[0]
    if (shareCommentFoldedSummary(shareCommentPlacementElement(placement))) {
      continue
    }
    if (line && line.height > 0) {
      tops.set(id, Math.round(line.top - from + Math.min(line.height, SIZE) / 2))
    }
  }
  return tops
}

function bubblesAt(
  comments: readonly ArtifactShareComment[],
  tops: ReadonlyMap<string, number>
): Bubble[] {
  const bubbles: Bubble[] = []
  for (const comment of comments) {
    const top = tops.get(comment.id)
    if (top === undefined) {
      continue
    }
    const last = bubbles.at(-1)
    if (last && Math.abs(top - last.top) < GAP) {
      last.comments.push(comment)
    } else {
      bubbles.push({ top, comments: [comment] })
    }
  }
  return bubbles
}

/** On the right of the text: the comments that wait, level with their lines, and "+" for a new one. */
export function ShareCommentBubbles({
  bodyRef,
  comments,
  currentId,
  isPhone,
  onOpen
}: {
  bodyRef: RefObject<HTMLDivElement | null>
  /** Those that wait, in the order of the text. */
  comments: readonly ArtifactShareComment[]
  currentId: string | undefined
  /** There it has no room beside the text: only what has no words to select gets a "+". */
  isPhone: boolean
  onOpen: (comments: readonly ArtifactShareComment[]) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { available, draft, moving, startDraft } = useShareComments()
  const placements = useShareCommentPlacements()
  const [tops, setTops] = useState<ReadonlyMap<string, number>>(new Map())
  const [pointed, setPointed] = useState<Pointed | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  const byTouch = isPhone || isTouch.matches

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (body) {
      setTops(topsIn(body, placements))
    }
  }, [bodyRef, placements])
  const bubbles = isPhone ? [] : bubblesAt(comments, tops)

  useEffect(() => {
    const body = bodyRef.current
    const scroller = body?.parentElement
    if (!available || !body || !scroller) {
      return
    }
    const point = ({ target, clientY, buttons, type }: PointerEvent): void => {
      if (
        !(target instanceof Element) ||
        layer.current?.contains(target) ||
        (type === 'pointermove' && buttons !== 0)
      ) {
        return
      }
      const found = target.closest<HTMLElement>(SHARE_COMMENT_BLOCK_SELECTOR)
      const isSelectable =
        found && !found.querySelector('[data-page-block]') && found.innerText.trim() !== ''
      const block = byTouch && isSelectable ? null : found
      setPointed((prior) => {
        if (!block) {
          const rect = prior?.block.getBoundingClientRect()
          // Still level with it, on the way to its button.
          return !byTouch && rect && clientY >= rect.top && clientY <= rect.bottom ? prior : null
        }
        const top = firstRowOf(block).top - body.getBoundingClientRect().top + SIZE / 2
        const place = (byTouch && besideButtons(block, layer.current)) || { top }
        return prior?.block === block && prior.top === place.top ? prior : { block, ...place }
      })
    }
    const leave = (): void => setPointed(null)
    const kind = byTouch ? 'pointerup' : 'pointermove'
    scroller.addEventListener(kind, point, { passive: true })
    scroller.addEventListener(BLOCK_POINTED_EVENT, point)
    // A finger that lifts has left as well.
    if (!byTouch) {
      scroller.addEventListener('pointerleave', leave)
    }
    return () => {
      scroller.removeEventListener(kind, point)
      scroller.removeEventListener(BLOCK_POINTED_EVENT, point)
      scroller.removeEventListener('pointerleave', leave)
    }
  }, [available, bodyRef, byTouch])

  // One of the buttons beside it can become words for a while, as when a file could not be read.
  useEffect(() => {
    if (pointed?.beside === undefined) {
      return
    }
    const follow = new ResizeObserver(() => {
      const place = besideButtons(pointed.block, layer.current)
      if (place && place.beside !== pointed.beside) {
        setPointed({ ...pointed, ...place })
      }
    })
    pointed.block
      .querySelectorAll('[data-embed-toolbar] button')
      .forEach((button) => follow.observe(button))
    return () => follow.disconnect()
  }, [pointed])

  const isTaken = pointed !== null && bubbles.some(({ top }) => Math.abs(top - pointed.top) < SIZE)
  const add = moving
    ? t('auto.components.selfHostedArtifacts.shareViewer.reselect', 'Change position')
    : t('markdownReader.notes.add', 'Comment on this block')
  return (
    <div
      ref={layer}
      className={isPhone ? 'share-bubbles is-inside' : 'share-bubbles'}
      data-orca-export-hide="true"
      data-share-comment-chrome=""
    >
      {bubbles.map(({ top, comments: here }) => (
        <button
          key={here[0]!.id}
          type="button"
          data-share-bubble
          className={
            here.some(({ id }) => id === currentId) ? 'share-bubble is-current' : 'share-bubble'
          }
          style={{ top }}
          aria-label={t('markdownReader.openNotes', '{{count}} open comments', {
            count: here.length,
            defaultValue_one: '{{count}} open comment'
          })}
          onClick={() => onOpen(here)}
        >
          {here.length > 1 ? <CommentCount count={here.length} /> : <CommentIcon aria-hidden />}
        </button>
      ))}
      {pointed && !draft && pointed.block.isConnected ? (
        <button
          type="button"
          className={
            pointed.beside === undefined ? 'share-bubble is-add' : 'share-bubble is-in-frame'
          }
          style={{ top: pointed.top + (isTaken ? SIZE : 0), right: pointed.beside }}
          aria-label={add}
          title={add}
          onClick={() => {
            startDraft(captureShareCommentBlock(pointed.block))
            setPointed(null)
          }}
        >
          <Plus aria-hidden />
        </button>
      ) : null}
    </div>
  )
}
