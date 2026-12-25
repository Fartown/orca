import React, { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { captureShareCommentSelection, ShareCommentPage } from './share-comment-anchors'
import { SHARE_COMMENT_ID_ATTRIBUTE } from './share-comment-blocks'
import {
  SHARE_DRAFT_PLACEMENT_ID,
  shareCommentFoldedSummary,
  useShareCommentPlacements,
  type ShareCommentPlacements
} from './ShareCommentPlacements'
import { useShareComments, type ShareCommentDraft } from './share-viewer-comments-state'

// Space between a line's text and its underline.
const UNDERLINE_GAP_PX = 2

type Mark = {
  key: string
  id: string
  left: number
  top: number
  width: number
  /** Of a block without words, which is marked as a whole. */
  height?: number
}

/** Each piece of a range's text; inline code is flagged, its smaller font must not set the line. */
function textLineRects(range: Range): { rect: DOMRect; code: boolean }[] {
  const root = range.commonAncestorContainer
  const rects: { rect: DOMRect; code: boolean }[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (
    let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode();
    node;
    node = walker.nextNode()
  ) {
    if (!range.intersectsNode(node) || !node.textContent?.trim()) {
      continue
    }
    const piece = document.createRange()
    piece.selectNodeContents(node)
    if (node === range.startContainer) {
      piece.setStart(node, range.startOffset)
    }
    if (node === range.endContainer) {
      piece.setEnd(node, range.endOffset)
    }
    const code = Boolean(node.parentElement?.closest('code'))
    for (const rect of piece.getClientRects()) {
      if (rect.width > 0) {
        rects.push({ rect, code })
      }
    }
    if (root.nodeType === Node.TEXT_NODE) {
      break
    }
  }
  return rects
}

/** One underline per visual line, just below its prose (code chips have their own padding). */
function underlineMarks(id: string, ranges: Range[], origin: DOMRect): Mark[] {
  const lines: {
    top: number
    bottom: number
    left: number
    right: number
    textBottom: number | null
    codeBottom: number
  }[] = []
  for (const { rect, code } of ranges.flatMap(textLineRects)) {
    const middle = (rect.top + rect.bottom) / 2
    const line = lines.find((candidate) => middle > candidate.top && middle < candidate.bottom)
    if (line) {
      line.left = Math.min(line.left, rect.left)
      line.right = Math.max(line.right, rect.right)
      if (code) {
        line.codeBottom = Math.max(line.codeBottom, rect.bottom)
      } else {
        line.textBottom = Math.max(line.textBottom ?? rect.bottom, rect.bottom)
      }
    } else {
      lines.push({
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        textBottom: code ? null : rect.bottom,
        codeBottom: code ? rect.bottom : -Infinity
      })
    }
  }
  return lines.map((line, index) => ({
    key: `${id}:${index}`,
    id,
    left: line.left - origin.left,
    top: (line.textBottom ?? line.codeBottom) - origin.top + UNDERLINE_GAP_PX,
    width: line.right - line.left
  }))
}

function blockMark(id: string, block: HTMLElement, origin: DOMRect): Mark {
  // What is after the first one is the button and, on a narrow page, the comments.
  const rect = (block.firstElementChild ?? block).getBoundingClientRect()
  const { width, height } = rect
  return { key: id, id, left: rect.left - origin.left, top: rect.top - origin.top, width, height }
}

/** Text in a folded section has no box. */
function marksFor(placements: ShareCommentPlacements, origin: DOMRect): Mark[] {
  return [...placements].flatMap(([id, placement]): Mark[] => {
    if (placement.kind === 'block') {
      return [blockMark(id, placement.block, origin)]
    }
    return placement.kind === 'text' &&
      !shareCommentFoldedSummary(placement.ranges[0]?.startContainer.parentElement ?? null)
      ? underlineMarks(id, placement.ranges, origin)
      : []
  })
}

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const position = document.caretPositionFromPoint?.(x, y)
  if (position) {
    return { node: position.offsetNode, offset: position.offset }
  }
  const range = document.caretRangeFromPoint?.(x, y)
  return range ? { node: range.startContainer, offset: range.startOffset } : null
}

/** Comments under a click: text comments whose text holds the caret, else whole-block ones. */
function commentsAt(placements: ShareCommentPlacements, event: MouseEvent): string[] {
  const caret = caretAt(event.clientX, event.clientY)
  const onText: string[] = []
  const onBlock: string[] = []
  for (const [id, placement] of placements) {
    if (id === SHARE_DRAFT_PLACEMENT_ID) {
      continue
    }
    if (
      placement.kind === 'text' &&
      caret &&
      placement.ranges.some((range) => range.isPointInRange(caret.node, caret.offset))
    ) {
      onText.push(id)
    } else if (
      placement.kind === 'block' &&
      event.target instanceof Node &&
      placement.block.contains(event.target)
    ) {
      onBlock.push(id)
    }
  }
  return onText.length > 0 ? onText : onBlock
}

/**
 * Marks what each comment is about with a dashed line under its selected text, or around a drawing or a page while its card is pointed at. Clicking marked text brings its card forward, cycling through comments that overlap.
 */
export function ShareCommentHighlights({
  bodyRef
}: {
  bodyRef: RefObject<HTMLDivElement | null>
}): React.JSX.Element | null {
  const { draft, activeCommentId, setActiveCommentId, attentionCommentId, flashComment } =
    useShareComments()
  const placements = useShareCommentPlacements()
  const [marks, setMarks] = useState<Mark[]>([])

  useLayoutEffect(() => {
    const body = bodyRef.current
    setMarks(body ? marksFor(placements, body.getBoundingClientRect()) : [])
  }, [bodyRef, placements])

  useEffect(() => {
    const body = bodyRef.current
    if (!body) {
      return
    }
    const onClick = (event: MouseEvent): void => {
      if (window.getSelection()?.isCollapsed === false) {
        return
      }
      const ids = commentsAt(placements, event)
      if (ids.length === 0) {
        return
      }
      const current = activeCommentId ? ids.indexOf(activeCommentId) : -1
      const id = ids[(current + 1) % ids.length] ?? ids[0]
      if (!id) {
        return
      }
      setActiveCommentId(id)
      flashComment(id)
      body
        .querySelector(`[${SHARE_COMMENT_ID_ATTRIBUTE}="${id}"]`)
        // As the app's rail centers a note's card when its text is clicked.
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
    body.addEventListener('click', onClick)
    return () => body.removeEventListener('click', onClick)
  }, [activeCommentId, bodyRef, flashComment, placements, setActiveCommentId])

  if (marks.length === 0) {
    return null
  }
  const active = draft ? SHARE_DRAFT_PLACEMENT_ID : activeCommentId
  // Why sorted: the emphasized comment paints last, over any comment sharing its text.
  const ordered = [...marks].sort(
    (left, right) => Number(left.id === active) - Number(right.id === active)
  )
  return (
    <div className="orca-share-comment-marks" aria-hidden="true">
      {ordered.map((mark) => (
        <span
          key={mark.key}
          className={[
            mark.height === undefined ? 'is-line' : 'is-block',
            mark.id === active ? 'is-active' : '',
            mark.id === attentionCommentId ? 'is-attention' : ''
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ left: mark.left, top: mark.top, width: mark.width, height: mark.height }}
        />
      ))}
    </div>
  )
}

type SelectionTarget = { draft: ShareCommentDraft; top: number; left: number }

/** The selection's text, its offsets in the blocks it covers and its exact source lines. */
function readSelection(body: HTMLElement): SelectionTarget | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null
  }
  const range = selection.getRangeAt(0)
  if (!range.intersectsNode(body)) {
    return null
  }
  const draft = captureShareCommentSelection(new ShareCommentPage(body), range)
  if (!draft) {
    return null
  }
  const rects = range.getClientRects()
  const anchor = [...rects].at(-1) ?? range.getBoundingClientRect()
  return {
    draft,
    top: anchor.bottom + 42 < window.innerHeight ? anchor.bottom + 6 : Math.max(8, anchor.top - 38),
    left: Math.max(8, Math.min(anchor.right - 40, window.innerWidth - 120))
  }
}

/** A floating "Comment" button under any text the reader selects in the document. */
export function ShareSelectionCommentButton({
  bodyRef,
  scrollRef
}: {
  bodyRef: RefObject<HTMLDivElement | null>
  scrollRef: RefObject<HTMLDivElement | null>
}): React.JSX.Element | null {
  const { available, draft, moving, startDraft } = useShareComments()
  const [target, setTarget] = useState<SelectionTarget | null>(null)
  const t = useTranslate()
  const label = moving
    ? t('auto.components.selfHostedArtifacts.shareViewer.reselect', 'Change position')
    : t('auto.components.selfHostedArtifacts.shareViewer.commentSelection', 'Comment')

  useEffect(() => {
    if (!available) {
      return
    }
    let frame = 0
    const update = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const body = bodyRef.current
        setTarget(body ? readSelection(body) : null)
      })
    }
    // Why follow the scroll: the selection stays, so its button must stay under it.
    const scroller = scrollRef.current
    document.addEventListener('selectionchange', update)
    scroller?.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', update)
      scroller?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [available, bodyRef, scrollRef])

  if (!target || draft) {
    return null
  }
  return (
    <div
      className="fixed z-40 rounded-md shadow-floating"
      style={{ top: target.top, left: target.left }}
    >
      <Button
        size="sm"
        onClick={(event) => {
          if (event.detail === 0) {
            startDraft(target.draft)
            window.getSelection()?.removeAllRanges()
            setTarget(null)
          }
        }}
        // Why pointerdown: by click time a tap has collapsed the selection and removed this button.
        onPointerDown={(event) => {
          event.preventDefault()
          startDraft(target.draft)
          window.getSelection()?.removeAllRanges()
          setTarget(null)
        }}
      >
        <MessageSquarePlus />
        {label}
      </Button>
    </div>
  )
}
