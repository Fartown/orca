import { isMarkdownComment } from '@/lib/source-control/review/comments/diff-comment-compat'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import type { DiffCommentOwner } from '@/store/slices/diff-comments/diff-comment-owner'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'
import { revealMarkdownNavigationDetails } from '../../editor/markdown/navigation/markdown-navigation-details'
import { richMarkdownAnnotationHighlightPluginKey } from '../../editor/rich-markdown/review/rich-markdown-annotation-highlight'
import { getRichMarkdownCommentBlocks } from '../../editor/rich-markdown/review/rich-markdown-comment-blocks'
import { richMarkdownTocHeadings } from '../../editor/rich-markdown/viewport/rich-markdown-toc-heading-target'
import { richMarkdownViewport } from '../../editor/rich-markdown/viewport/rich-markdown-viewport'
import {
  locateMarkdownNote,
  type LocatedMarkdownNote,
  type MarkdownPositionState
} from '../../markdown-review-anchor-recovery/review-anchor-position'
import { observeMarkdownVisibility } from '../../markdown-review-anchor-recovery/markdown-visibility'
import { firstRowOf } from '@/markdown-embed-blocks/first-row-of'
import { flatHeadings } from '../contents/flat-headings'
import { headingAbove, upperPlaceOf, type HeadingOnScreen } from '../headings-on-screen'
import { flash } from '../layout/flash'
import { useReaderSession, type ReaderNotes } from '../reader-session'

const sameStates = (
  a: ReadonlyMap<string, MarkdownPositionState>,
  b: ReadonlyMap<string, MarkdownPositionState>
): boolean => a.size === b.size && [...a].every(([id, state]) => b.get(id) === state)

/** Gives the panels around the editor its headings and the places of its notes. */
export function useRichReaderView({
  editor,
  scrollContainerRef,
  contents,
  owner,
  filePath,
  comments,
  content,
  lineOffset,
  canAnnotate,
  onNavigate,
  onMove,
  onFind,
  isMoving
}: {
  editor: Editor
  scrollContainerRef: RefObject<HTMLDivElement | null>
  contents: MarkdownTocItem[]
  owner: DiffCommentOwner | null
  filePath: string
  comments: readonly DiffComment[]
  content: string
  lineOffset: number
  canAnnotate: boolean
  onNavigate: (id: string) => void
  onMove: (note: DiffComment) => void
  onFind: () => void
  isMoving: boolean
}): void {
  const session = useReaderSession()
  const [states, setStates] = useState<ReadonlyMap<string, MarkdownPositionState>>(new Map())
  const latest = useRef({ onMove, onFind })
  useLayoutEffect(() => {
    latest.current = { onMove, onFind }
  })

  useEffect(() => {
    if (!session || editor.isDestroyed || comments.length === 0) {
      return
    }
    const refresh = (): void => {
      if (editor.isDestroyed) {
        return
      }
      const blocks = getRichMarkdownCommentBlocks(editor)
      const next = new Map(
        comments.map((comment) => [
          comment.id,
          locateMarkdownNote({
            editor,
            comment,
            blocks,
            markdownSourceLineOffset: lineOffset
          }).kind
        ])
      )
      setStates((prior) => (sameStates(prior, next) ? prior : next))
    }
    refresh()
    return observeMarkdownVisibility(editor.view.dom, refresh)
  }, [session, editor, comments, content, lineOffset])

  useLayoutEffect(() => {
    const scroller = scrollContainerRef.current
    if (!session || editor.isDestroyed || !scroller) {
      return
    }
    const { view } = editor
    let known: { doc: unknown; headings: HeadingOnScreen[] } | undefined
    const headingsNow = (): HeadingOnScreen[] => {
      if (known?.doc !== editor.state.doc) {
        known = {
          doc: editor.state.doc,
          headings: richMarkdownTocHeadings(view.dom, flatHeadings(contents))
        }
      }
      return known.headings
    }
    const headingAt = (top: number): string | undefined => headingAbove(headingsNow(), top)
    const locate = (comment: DiffComment): LocatedMarkdownNote =>
      locateMarkdownNote({
        editor,
        comment,
        blocks: getRichMarkdownCommentBlocks(editor),
        markdownSourceLineOffset: lineOffset
      })
    const elementAt = (position: number): HTMLElement | null => {
      const node = view.nodeDOM(position) ?? view.domAtPos(position).node
      return node instanceof HTMLElement ? node : node.parentElement
    }
    const blockOf = (note: DiffComment): HTMLElement | null => {
      const { ranges, isBlock } = locate(note)
      const [range] = ranges
      return range && isBlock ? elementAt(range.from) : null
    }
    const outlineOf = (note: DiffComment): DOMRect | null =>
      blockOf(note)?.getBoundingClientRect() ?? null
    const rectOf = (note: DiffComment): DOMRect | null => {
      const [range] = locate(note).ranges
      if (!range || editor.isDestroyed) {
        return null
      }
      const block = blockOf(note)
      if (block) {
        const row = firstRowOf(block)
        return row.height > 0 ? row : null
      }
      const { left, top, bottom } = view.coordsAtPos(range.from)
      return bottom > top ? new DOMRect(left, top, 0, bottom - top) : null
    }
    const notes: ReaderNotes | null =
      owner && canAnnotate
        ? {
            owner,
            worktreeId: owner.worktreeId,
            filePath,
            content,
            notes: comments.filter(isMarkdownComment),
            states,
            orderOf: (note) => [
              locate(note).ranges[0]?.from ?? view.state.doc.content.size + note.lineNumber
            ],
            rectOf,
            outlineOf,
            scrollTo: (note) => {
              const { kind, ranges } = locate(note)
              const element = ranges[0] && elementAt(ranges[0].from)
              if (element) {
                revealMarkdownNavigationDetails(element)
              }
              if (kind === 'rewritten') {
                flash(element)
              }
              richMarkdownViewport(scroller).scroll(() => {
                const rect = rectOf(note)
                if (rect) {
                  scroller.scrollTo({
                    top: upperPlaceOf(scroller, rect),
                    behavior: motionSafeScrollBehavior()
                  })
                }
              })
            },
            mark: (note) => {
              if (editor.isDestroyed) {
                return
              }
              const located = note && locate(note)
              const from = located?.ranges[0]?.from
              const to = located?.ranges.at(-1)?.to
              view.dispatch(
                editor.state.tr.setMeta(richMarkdownAnnotationHighlightPluginKey, {
                  activeRange:
                    located && !located.isBlock && from !== undefined && to !== undefined
                      ? { from, to }
                      : null
                })
              )
            },
            startMove: (note) => latest.current.onMove(note),
            isMoving
          }
        : null
    session.update({
      view: {
        kind: 'rich',
        scroller,
        body: view.dom,
        contents,
        isRead: true,
        isLong: false,
        goToHeading: onNavigate,
        openFind: () => latest.current.onFind(),
        headingAt,
        rectOfHeading: (id) => {
          const rect = headingsNow()
            .find((heading) => heading.id === id)
            ?.element.getBoundingClientRect()
          return rect && rect.height > 0 ? rect : null
        },
        headingOfNote: (note) => {
          const rect = rectOf(note)
          return rect ? headingAt(rect.top + 1) : undefined
        },
        notes
      }
    })
  }, [
    session,
    editor,
    scrollContainerRef,
    contents,
    owner,
    filePath,
    comments,
    content,
    states,
    lineOffset,
    canAnnotate,
    onNavigate,
    isMoving
  ])
  useLayoutEffect(() => () => session?.update({ view: null }), [session])
}
