import { useCallback, useEffect, useState, type RefObject } from 'react'
import { previewHasAnnotationBlockKey } from '../editor/markdown-preview/review/markdown-preview-annotation-shortcut'
import { followBlockKey, nearestBlockKey } from './followed-block'
import { createWrittenNote, type WrittenNote } from './use-written-note'

type OpenNote = {
  blockKey: string
  /** What the block was called when the note was opened. */
  openedOn: string
  written: WrittenNote
}

type BlockKey = string | null

/** The blocks of a long document are drawn later than the rest of it. */
function isAwaited(root: HTMLElement): boolean {
  const long = root.querySelector('[data-markdown-virtual-preview]')
  return long !== null && !long.hasAttribute('data-rows-drawn')
}

/** The note that is being written in the preview: it stays on its block when the document changes. */
export function useOpenNote(rootRef: RefObject<HTMLElement | null>, renderedContent: string) {
  const [openNote, setOpenNote] = useState<OpenNote | null>(null)
  const setActiveAnnotationBlockKey = useCallback(
    (next: BlockKey | ((current: BlockKey) => BlockKey)): void =>
      setOpenNote((current) => {
        const blockKey = typeof next === 'function' ? next(current?.blockKey ?? null) : next
        if (blockKey === null) {
          return null
        }
        // What was written for one block is not lost when the reader picks another for it.
        const written = createWrittenNote(current?.written.read().body)
        return { blockKey, openedOn: blockKey, written }
      }),
    []
  )
  const keepOpenNoteOn = useCallback(
    (blockKey: string): void => setOpenNote((current) => current && { ...current, blockKey }),
    []
  )
  /** Closes the one that holds `written`, wherever its block is by now, and no other. */
  const closeOpenNote = useCallback(
    (written: WrittenNote | undefined): void =>
      setOpenNote((current) => (current?.written === written ? null : current)),
    []
  )
  useEffect(() => {
    const root = rootRef.current
    if (!openNote || !root) {
      return
    }
    const settle = (): void => {
      if (previewHasAnnotationBlockKey(root, openNote.blockKey) || isAwaited(root)) {
        return
      }
      const hasText = openNote.written.read().body.trim() !== ''
      const blockKey = hasText ? nearestBlockKey(root, openNote.blockKey) : null
      setOpenNote(blockKey === null ? null : { ...openNote, blockKey })
    }
    settle()
    const rows = new MutationObserver(settle)
    rows.observe(root, { subtree: true, attributeFilter: ['data-rows-drawn'] })
    return () => rows.disconnect()
  }, [openNote, renderedContent, rootRef])
  return {
    openNote,
    activeAnnotationBlockKey: openNote?.blockKey ?? null,
    setActiveAnnotationBlockKey,
    keepOpenNoteOn,
    closeOpenNote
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
