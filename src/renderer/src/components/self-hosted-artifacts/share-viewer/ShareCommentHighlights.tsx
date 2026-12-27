import { useEffect, useEffectEvent, useLayoutEffect, useState, type RefObject } from 'react'
import type { ArtifactShareComment } from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import {
  SHARE_DRAFT_PLACEMENT_ID,
  shareCommentFoldedSummary,
  useShareCommentPlacements,
  type ShareCommentPlacements
} from './ShareCommentPlacements'
import { useShareComments } from './share-viewer-comments-state'

// Space between a line's text and its underline, which is the lower edge of the mark.
const UNDERLINE_GAP_PX = 3
/** What does something of its own when it is pressed. */
const CONTROL = 'a, button, summary, input, textarea'

type Mark = {
  key: string
  id: string
  left: number
  top: number
  width: number
  height: number
  /** Else it is around a block without words. */
  isLine: boolean
  /** The large title is over the bar, and so is the line below it. */
  isInTitle: boolean
}

/** These cut off the words that do not fit into them. */
const CUTS_OFF = '.tableWrapper, pre, .share-title h1'

/** What of `rect` is still in the box; what a table or a line of code has scrolled out has no line. */
function inBox(rect: DOMRect, box: DOMRect | undefined): DOMRect {
  if (!box) {
    return rect
  }
  const left = Math.max(rect.left, box.left)
  return new DOMRect(left, rect.top, Math.min(rect.right, box.right) - left, rect.height)
}

/** Each piece of a range's text; inline code is flagged, its smaller font must not set the line. */
function textLineRects(range: Range): { rect: DOMRect; code: boolean }[] {
  const root = range.commonAncestorContainer
  const rects: { rect: DOMRect; code: boolean }[] = []
  const boxes = new Map<Element, DOMRect>()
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
    const cutter = node.parentElement?.closest(CUTS_OFF)
    if (cutter && !boxes.has(cutter)) {
      boxes.set(cutter, cutter.getBoundingClientRect())
    }
    for (const whole of piece.getClientRects()) {
      const rect = inBox(whole, cutter ? boxes.get(cutter) : undefined)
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
  const isInTitle = ranges[0]?.startContainer.parentElement?.closest('.share-title') != null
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
    top: line.top - origin.top,
    width: line.right - line.left,
    height: (line.textBottom ?? line.codeBottom) - line.top + UNDERLINE_GAP_PX,
    isLine: true,
    isInTitle
  }))
}

function blockMark(id: string, block: HTMLElement, origin: DOMRect): Mark {
  const rect = (block.firstElementChild ?? block).getBoundingClientRect()
  return {
    key: id,
    id,
    left: rect.left - origin.left,
    top: rect.top - origin.top,
    width: rect.width,
    height: rect.height,
    isLine: false,
    isInTitle: false
  }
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

const isOnRange = (range: Range, x: number, y: number): boolean =>
  [...range.getClientRects()].some(
    ({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom
  )

/** Comments under a press: those on the words that are pressed, the shortest first, else those on the block. */
export function commentsAt(placements: ShareCommentPlacements, event: MouseEvent): string[] {
  const { clientX, clientY } = event
  const caret = caretAt(clientX, clientY)
  const onText: { id: string; length: number }[] = []
  const onBlock: string[] = []
  for (const [id, placement] of placements) {
    if (id === SHARE_DRAFT_PLACEMENT_ID) {
      continue
    }
    if (
      placement.kind === 'text' &&
      caret &&
      placement.ranges.some(
        (range) =>
          range.isPointInRange(caret.node, caret.offset) && isOnRange(range, clientX, clientY)
      )
    ) {
      onText.push({ id, length: placement.ranges.join('').length })
    } else if (
      placement.kind === 'block' &&
      event.target instanceof Node &&
      placement.block.contains(event.target)
    ) {
      onBlock.push(id)
    }
  }
  return onText.length > 0
    ? onText.sort((a, b) => a.length - b.length).map(({ id }) => id)
    : onBlock
}

/**
 * Marks what each comment is about with a line under its text, or around a drawing or a page while
 * it is the chosen one. A press on marked text chooses its comment, and the next one that it has.
 */
export function ShareCommentHighlights({
  bodyRef,
  comments,
  currentId,
  onChoose
}: {
  bodyRef: RefObject<HTMLDivElement | null>
  comments: readonly ArtifactShareComment[]
  /** The one that is chosen in the list, while the list is open. */
  currentId: string | undefined
  onChoose: (comment: ArtifactShareComment) => void
}): React.JSX.Element | null {
  const { draft } = useShareComments()
  const placements = useShareCommentPlacements()
  const [marks, setMarks] = useState<Mark[]>([])

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) {
      setMarks([])
      return
    }
    const draw = (): void => setMarks(marksFor(placements, body.getBoundingClientRect()))
    draw()
    // A table or a line of code that scrolls takes its words along.
    let frame = 0
    const onScroll = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(draw)
    }
    body.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => {
      cancelAnimationFrame(frame)
      body.removeEventListener('scroll', onScroll, true)
    }
  }, [bodyRef, placements])

  const choose = useEffectEvent((event: MouseEvent): void => {
    if (
      window.getSelection()?.isCollapsed === false ||
      (event.target instanceof Element && event.target.closest(CONTROL))
    ) {
      return
    }
    const ids = commentsAt(placements, event)
    const id = ids[(currentId ? ids.indexOf(currentId) + 1 : 0) % ids.length]
    const comment = comments.find((one) => one.id === id)
    if (comment) {
      onChoose(comment)
    }
  })
  useEffect(() => {
    const body = bodyRef.current
    if (!body) {
      return
    }
    // Only the element that is pointed at: a class around the text would restyle all of it.
    let pointed: HTMLElement | null = null
    const onMove = (event: PointerEvent): void => {
      if (pointed !== event.target) {
        pointed?.style.removeProperty('cursor')
        pointed = event.target instanceof HTMLElement ? event.target : null
      }
      if (pointed && !pointed.closest(CONTROL)) {
        pointed.style.cursor = commentsAt(placements, event).length > 0 ? 'pointer' : ''
      }
    }
    body.addEventListener('click', choose)
    body.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      pointed?.style.removeProperty('cursor')
      body.removeEventListener('click', choose)
      body.removeEventListener('pointermove', onMove)
    }
  }, [bodyRef, placements])

  if (marks.length === 0) {
    return null
  }
  const active = draft ? SHARE_DRAFT_PLACEMENT_ID : currentId
  const resolved = new Set(comments.flatMap(({ id, resolvedAt }) => (resolvedAt ? [id] : [])))
  return (
    <div className="orca-share-comment-marks" aria-hidden="true">
      {marks.map((mark) => (
        <span
          key={mark.key}
          className={[
            mark.isLine ? 'is-line' : 'is-block',
            mark.id === active ? 'is-active' : '',
            mark.id === SHARE_DRAFT_PLACEMENT_ID ? 'is-draft' : '',
            resolved.has(mark.id) ? 'is-resolved' : '',
            mark.isInTitle ? 'is-in-title' : ''
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ left: mark.left, top: mark.top, width: mark.width, height: mark.height }}
        />
      ))}
    </div>
  )
}
