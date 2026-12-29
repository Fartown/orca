import type { DiffComment } from '../file-review/diff-comment-types'
import {
  markdownNoteAnchor,
  type MarkdownNoteAnchor
} from '../markdown-review-anchor-recovery/markdown-note'

// The command line imports this file: no Markdown parser, which its package does not have.

export type SourceLines = { startLine: number; endLine: number }

/** The lines a view draws a comment on; `isEdited` when the text there is not quite what it quotes. */
export type DrawnLines = SourceLines & { isEdited?: boolean }

/** Where a comment was left, as it was saved. */
export type NotePlace = SourceLines & {
  quote?: string
  anchor?: Omit<MarkdownNoteAnchor, 'original'>
}

export const placeOfNote = (note: DiffComment): NotePlace => ({
  startLine: note.startLine ?? note.lineNumber,
  endLine: note.lineNumber,
  quote: note.selectedText,
  anchor: markdownNoteAnchor(note)
})

/** `isFound` is false when the text no longer has what the comment is on: these are the lines it had. */
export type NoteLines = SourceLines & {
  isFound: boolean
  /** The text is still there, with small edits. */
  isEdited?: boolean
}
