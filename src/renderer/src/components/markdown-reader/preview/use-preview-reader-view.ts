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
import { flatHeadings } from '../contents/ContentsPanel'
import { centerOf, headingAbove } from '../headings-on-screen'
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
      const rect = spot?.ranges[0]?.getClientRects()[0] ?? spot?.element.getBoundingClientRect()
      return rect && rect.height > 0 ? rect : null
    }
    const notes: ReaderNotes | null =
      commentOwner && canShowReviewTools
        ? {
            owner: commentOwner,
            worktreeId: commentOwner.worktreeId,
            filePath,
            content,
            notes: markdownComments.filter(isMarkdownComment),
            states: new Map(Array.from(positions, ([id, { state }]) => [id, state])),
            orderOf: (note) => {
              const rect = rectOf(note)
              return [lineOf(note), rect?.top ?? 0, rect?.left ?? 0]
            },
            rectOf,
            outlineOf: (note) => {
              const spot = spotOf(note.id)
              return spot && spot.ranges.length === 0 ? spot.element.getBoundingClientRect() : null
            },
            scrollTo: (note) => {
              const spot = spotOf(note.id)
              if (!spot) {
                scrollToSourceLine(lineOf(note))
                return
              }
              revealMarkdownNavigationDetails(spot.element)
              const rect = rectOf(note)
              if (rect) {
                scroller.scrollTo({
                  top: centerOf(scroller, rect),
                  behavior: motionSafeScrollBehavior()
                })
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
        isLong,
        goToHeading: navigateToTableOfContentsItem,
        openFind: () => latest.current.openSearch(),
        headingAt,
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
    const onClick = ({ target, clientX, clientY }: MouseEvent): void => {
      if (
        !(target instanceof Element) ||
        target.closest(NOT_THE_TEXT) ||
        window.getSelection()?.isCollapsed === false
      ) {
        return
      }
      const note = markdownComments.find(
        ({ id, resolved }) =>
          !resolved &&
          spotOf(id)?.ranges.some((range) =>
            Array.from(range.getClientRects()).some(
              (rect) =>
                clientX >= rect.left &&
                clientX <= rect.right &&
                clientY >= rect.top &&
                clientY <= rect.bottom
            )
          )
      )
      if (note) {
        session.showNote(note.id)
      }
    }
    body.addEventListener('click', onClick)
    return () => body.removeEventListener('click', onClick)
  }, [session, bodyRef, markdownComments, spotOf])
}
