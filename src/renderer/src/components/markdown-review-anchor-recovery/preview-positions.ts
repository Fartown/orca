import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { markdownNoteAnchor } from '../../../../shared/markdown-review-anchor-recovery/markdown-note'
import { resolveMarkdownPosition } from './markdown-position'
import { previewDocument, previewRange } from './preview-document'
import type { MarkdownPositionState } from './review-anchor-position'
import { hiddenMarkdownNode, observeMarkdownVisibility } from './markdown-visibility'
import './preview-positions.css'

type Lines = { startLine: number; endLine: number }
type Placement = { state: MarkdownPositionState; range?: Lines }
type Preview = ReturnType<typeof previewDocument>
function place(view: Preview, note: DiffComment, marks: Range[]): Placement {
  if (view.incomplete) {
    return { state: 'hidden' }
  }
  const result = resolveMarkdownPosition(view.index, {
    quote: note.selectedText,
    anchorContext: markdownNoteAnchor(note)
  })
  if (!('segments' in result) || !result.segments.length) {
    return { state: result.kind }
  }
  const block = view.blocks[result.segments[0]!.blockIndex]!
  const ranges = result.segments.map((seg) => previewRange(view, seg))
  if (
    ranges.some(
      (range) =>
        !range ||
        !range.getClientRects().length ||
        hiddenMarkdownNode(range.startContainer, block.el.ownerDocument.body) ||
        hiddenMarkdownNode(range.endContainer, block.el.ownerDocument.body)
    )
  ) {
    return { state: 'hidden' }
  }
  if (result.kind === 'exact') {
    for (const range of ranges) {
      if (range) {
        marks.push(range)
      }
    }
  }
  return { state: result.kind, range: { startLine: block.startLine, endLine: block.endLine } }
}

const highlightName = 'orca-markdown-review-selection'
function mark(ranges: Range[]) {
  if (!ranges.length || typeof Highlight === 'undefined') {
    return
  }
  const group = CSS.highlights.get(highlightName) ?? new Highlight()
  for (const range of ranges) {
    group.add(range)
  }
  CSS.highlights.set(highlightName, group)
  return () => {
    for (const range of ranges) {
      group.delete(range)
    }
    if (!group.size) {
      CSS.highlights.delete(highlightName)
    }
  }
}

export function usePreviewPositions(
  root: RefObject<HTMLElement | null>,
  comments: DiffComment[],
  content: string,
  enabled: boolean
) {
  const [positions, setPositions] = useState(new Map<string, Placement>())
  useLayoutEffect(() => {
    const container = root.current
    if (!enabled || !container || !comments.length) {
      return
    }
    let clearMarks: (() => void) | undefined
    const refresh = () => {
      clearMarks?.()
      const view = previewDocument(container)
      const marks: Range[] = []
      const map = new Map<string, Placement>()
      for (const note of comments) {
        map.set(note.id, place(view, note, marks))
      }
      setPositions((previous) => {
        if (previous.size !== map.size) {
          return map
        }
        for (const [id, next] of map) {
          const prior = previous.get(id)
          if (
            prior?.state !== next.state ||
            prior.range?.startLine !== next.range?.startLine ||
            prior.range?.endLine !== next.range?.endLine
          ) {
            return map
          }
        }
        return previous
      })
      clearMarks = mark(marks)
    }
    refresh()
    const stop = observeMarkdownVisibility(container, refresh, true)
    return () => {
      stop()
      clearMarks?.()
    }
  }, [content, root, comments, enabled])
  const commentsForRange = useCallback(
    (range: Lines) =>
      comments.filter((note) => {
        const placed = positions.get(note.id)
        if (!placed) {
          return false
        }
        return placed.range
          ? placed.range.startLine === range.startLine && placed.range.endLine === range.endLine
          : range.startLine === 0
      }),
    [comments, positions]
  )
  return { positions, commentsForRange }
}
