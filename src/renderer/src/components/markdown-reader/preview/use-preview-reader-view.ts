import { isMarkdownComment } from '@/lib/source-control/review/comments/diff-comment-compat'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import { revealMarkdownNavigationDetails } from '../../editor/markdown/navigation/markdown-navigation-details'
import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'
import type { MarkdownPreviewDocument } from '../../editor/markdown-preview/document-worker/markdown-preview-document-types'
import type { MarkdownPreviewReviewActions } from '../../editor/markdown-preview/review/use-markdown-preview-review-actions'
import type { MarkdownPreviewFoundation } from '../../editor/markdown-preview/surface/use-markdown-preview-foundation'
import type { MarkdownPreviewViewport } from '../../editor/markdown-preview/viewport/use-markdown-preview-viewport'
import { firstRowOf } from '@/markdown-embed-blocks/first-row-of'
import { isMarkdownNoteThere } from '../../markdown-review-anchor-recovery/review-anchor-position'
import { flatHeadings } from '../contents/flat-headings'
import { headingAbove, revealSideways, upperPlaceOf } from '../headings-on-screen'
import { flash } from '../layout/flash'
import { useReaderSession, type ReaderNotes } from '../reader-session'
import { markActiveNote } from './preview-note-marks'

const NOT_THE_TEXT = 'a,button,input,textarea,select,summary,[contenteditable="true"]'

/** The heading that each block of a long document is under: only a few of them are drawn. */
function headingsOfBlocks(
  document: MarkdownPreviewDocument,
  contents: readonly MarkdownTocItem[]
): (string | undefined)[] {
  const ids = new Set(contents.map(({ id }) => id))
  let heading: string | undefined
  return document.blocks.map(({ anchors }) => {
    heading = anchors.findLast((id) => ids.has(id)) ?? heading
    return heading
  })
}

/** Gives the panels around a preview its headings and the places of its notes. */
export function usePreviewReaderView({
  foundation,
  viewport,
  reviewActions,
  contents,
  longDocument,
  isLong,
  content,
  filePath
}: {
  foundation: MarkdownPreviewFoundation
  viewport: MarkdownPreviewViewport
  reviewActions: MarkdownPreviewReviewActions
  contents: MarkdownTocItem[]
  longDocument: MarkdownPreviewDocument | null
  isLong: boolean
  content: string
  filePath: string
}): void {
  const session = useReaderSession()
  const { rootRef, bodyRef, commentOwner, canShowReviewTools, markdownComments } = foundation
  const { scrollToSourceLine, navigateToTableOfContentsItem, openSearch } = viewport
  const { positions, spotOf, move } = reviewActions
  const clearMark = useRef<(() => void) | null>(null)
  const latest = useRef({ startMove: move.start, openSearch })
  useLayoutEffect(() => {
    latest.current = { startMove: move.start, openSearch }
  })
  const isMoving = move.note !== null
  const headings = useMemo(() => flatHeadings(contents), [contents])
  const blockHeadings = useMemo(
    () => (longDocument ? headingsOfBlocks(longDocument, headings) : null),
    [longDocument, headings]
  )

  useLayoutEffect(() => {
    const scroller = rootRef.current
    const body = bodyRef.current
    if (!session || !scroller || !body) {
      return
    }
    const ids = new Set(headings.map(({ id }) => id))
    const headingAt = (top: number): string | undefined => {
      if (blockHeadings) {
        const drawn = Array.from(body.querySelectorAll<HTMLElement>('[data-preview-block-index]'))
          .filter((block) => block.getBoundingClientRect().top <= top)
          .map((block) => Number(block.dataset.previewBlockIndex))
        return drawn.length > 0 ? blockHeadings[Math.max(...drawn)] : undefined
      }
      const drawn = Array.from(body.querySelectorAll('h1,h2,h3,h4,h5,h6'), (element) => ({
        id: element.id,
        element
      }))
      return headingAbove(
        drawn.filter(({ id }) => ids.has(id)),
        top
      )
    }
    const lineOf = (note: DiffComment): number =>
      positions.get(note.id)?.range?.startLine ?? note.startLine ?? note.lineNumber
    const rectOf = (note: DiffComment): DOMRect | null => {
      const spot = spotOf(note.id)
      const rect = spot?.ranges[0]?.getClientRects()[0] ?? (spot && firstRowOf(spot.element))
      return rect && rect.height > 0 ? rect : null
    }
    const noteAt = (x: number, y: number): DiffComment | undefined =>
      markdownComments
        .filter(({ id }) =>
          spotOf(id)?.ranges.some((range) =>
            Array.from(range.getClientRects()).some(
              ({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom
            )
          )
        )
        .toSorted((a, b) => (a.selectedText?.length ?? 0) - (b.selectedText?.length ?? 0))[0]
    const notes: ReaderNotes | null =
      commentOwner && canShowReviewTools
        ? {
            owner: commentOwner,
            worktreeId: commentOwner.worktreeId,
            filePath,
            content,
            notes: markdownComments.filter(isMarkdownComment),
            states: new Map(Array.from(positions, ([id, { state }]) => [id, state])),
            linesOf: (note) => {
              const placed = positions.get(note.id)
              return placed?.range && isMarkdownNoteThere(placed.state)
                ? { ...placed.range, isEdited: placed.state === 'edited' }
                : undefined
            },
            orderOf: (note) => {
              const rect = rectOf(note)
              return [lineOf(note), rect?.top ?? 0, rect?.left ?? 0]
            },
            rectOf,
            outlineOf: (note) => {
              const spot = spotOf(note.id)
              return spot && spot.ranges.length === 0 ? spot.element.getBoundingClientRect() : null
            },
            noteAt,
            scrollTo: (note) => {
              const spot = spotOf(note.id)
              // Words that were rewritten have no place of their own, only a block.
              const key = positions.get(note.id)?.key
              const element =
                spot?.element ??
                (key
                  ? body.querySelector<HTMLElement>(
                      `[data-annotation-block-key="${CSS.escape(key)}"]`
                    )
                  : null)
              if (!element) {
                scrollToSourceLine(lineOf(note))
                return
              }
              revealMarkdownNavigationDetails(element)
              const rect = spot ? rectOf(note) : element.getBoundingClientRect()
              if (rect) {
                revealSideways(spot?.ranges[0]?.startContainer.parentElement ?? element, [rect])
                scroller.scrollTo({
                  top: upperPlaceOf(scroller, rect),
                  behavior: motionSafeScrollBehavior()
                })
              }
              if (!spot) {
                flash(element)
              }
            },
            mark: (note) => {
              clearMark.current?.()
              clearMark.current = note ? markActiveNote(spotOf(note.id)?.ranges ?? []) : null
            },
            startMove: (note) => latest.current.startMove(note),
            isMoving
          }
        : null
    session.update({
      view: {
        kind: 'preview',
        scroller,
        body,
        contents,
        isRead: !isLong || longDocument !== null,
        isLong,
        goToHeading: navigateToTableOfContentsItem,
        openFind: () => latest.current.openSearch(),
        headingAt,
        rectOfHeading: (id) => {
          const rect = body.querySelector(`[id="${CSS.escape(id)}"]`)?.getBoundingClientRect()
          return rect && rect.height > 0 ? rect : null
        },
        headingOfNote: (note) => {
          const rect = rectOf(note)
          if (rect) {
            return headingAt(rect.top + 1)
          }
          const line = lineOf(note)
          const block = longDocument?.blocks.findLast(
            ({ sourceLine }) => sourceLine !== null && sourceLine <= line
          )
          return block && blockHeadings ? blockHeadings[block.index] : undefined
        },
        notes
      }
    })
  }, [
    session,
    rootRef,
    bodyRef,
    commentOwner,
    canShowReviewTools,
    markdownComments,
    positions,
    spotOf,
    isMoving,
    contents,
    headings,
    blockHeadings,
    longDocument,
    isLong,
    content,
    filePath,
    scrollToSourceLine,
    navigateToTableOfContentsItem
  ])
  useLayoutEffect(
    () => () => {
      clearMark.current?.()
      session?.update({ view: null })
    },
    [session]
  )

  // The underlined words of a note show it in the list.
  useEffect(() => {
    const body = bodyRef.current
    if (!session || !body) {
      return
    }
    const noteAt = (x: number, y: number): DiffComment | undefined =>
      session.getSnapshot().view?.notes?.noteAt?.(x, y)
    const onClick = ({ target, clientX, clientY }: MouseEvent): void => {
      if (
        target instanceof Element &&
        !target.closest(NOT_THE_TEXT) &&
        window.getSelection()?.isCollapsed !== false
      ) {
        const note = noteAt(clientX, clientY)
        if (note) {
          session.showNote(note.id)
        }
      }
    }
    // The style of one element: a class on the text would have all of it laid out again.
    let pointed: HTMLElement | null = null
    const onMove = ({ target, clientX, clientY }: PointerEvent): void => {
      if (pointed !== target) {
        pointed?.style.removeProperty('cursor')
        pointed = target instanceof HTMLElement ? target : null
      }
      if (pointed && !pointed.closest(NOT_THE_TEXT)) {
        pointed.style.cursor = noteAt(clientX, clientY) ? 'pointer' : ''
      }
    }
    body.addEventListener('click', onClick)
    body.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      body.removeEventListener('click', onClick)
      body.removeEventListener('pointermove', onMove)
      pointed?.style.removeProperty('cursor')
    }
  }, [session, bodyRef])
}
