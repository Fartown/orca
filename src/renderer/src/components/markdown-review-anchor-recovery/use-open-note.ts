import { createRef, useCallback, useEffect, useState, type RefObject } from 'react'
import { previewHasAnnotationBlockKey } from '../editor/markdown-preview/review/markdown-preview-annotation-shortcut'
import { followBlockKey, nearestBlockKey } from './followed-block'
import type { WrittenNote } from './use-written-note'

type OpenNote = {
  blockKey: string
  /** What the block was called when the note was opened. */
  openedOn: string
  writtenRef: RefObject<WrittenNote | null>
}

type BlockKey = string | null

/** The note that is being written in the preview: it stays on its block when the document changes. */
export function useOpenNote(rootRef: RefObject<HTMLElement | null>, renderedContent: string) {
  const [openNote, setOpenNote] = useState<OpenNote | null>(null)
  const setActiveAnnotationBlockKey = useCallback(
    (next: BlockKey | ((current: BlockKey) => BlockKey)): void =>
      setOpenNote((current) => {
        const was = current?.blockKey ?? null
        const blockKey = typeof next === 'function' ? next(was) : next
        if (blockKey === was) {
          return current
        }
        // What was written for one block is not lost when the reader picks another for it.
        const writtenRef = current?.writtenRef ?? createRef()
        return blockKey === null ? null : { blockKey, openedOn: blockKey, writtenRef }
      }),
    []
  )
  const keepOpenNoteOn = useCallback(
    (blockKey: string): void => setOpenNote((current) => current && { ...current, blockKey }),
    []
  )
  useEffect(() => {
    const root = rootRef.current
    if (
      !openNote ||
      !root ||
      previewHasAnnotationBlockKey(root, openNote.blockKey) ||
      // The blocks of a long document are drawn later on.
      root.querySelector('[data-markdown-virtual-preview]')
    ) {
      return
    }
    const nearest = openNote.writtenRef.current?.body.trim()
      ? nearestBlockKey(root, openNote.blockKey)
      : null
    setOpenNote(nearest === null ? null : { ...openNote, blockKey: nearest })
  }, [openNote, renderedContent, rootRef])
  return {
    openNote,
    activeAnnotationBlockKey: openNote?.blockKey ?? null,
    setActiveAnnotationBlockKey,
    keepOpenNoteOn
  }
}

/** While `content` is drawn: the note goes where its block is in it. */
export function useNoteFollowsContent(
  content: string,
  openNote: OpenNote | null,
  keepOpenNoteOn: (blockKey: string) => void
): void {
  const [drawn, setDrawn] = useState(content)
  if (drawn !== content) {
    setDrawn(content)
    if (openNote) {
      keepOpenNoteOn(followBlockKey(drawn, content, openNote.blockKey))
    }
  }
}
