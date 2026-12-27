import {
  formatMarkdownReviewNotes,
  type LinesOfNote,
  type MarkdownReviewNote
} from './markdown-review-notes'

export type MarkdownReviewNoteClipboardWriter = (text: string) => Promise<void>

export async function copyMarkdownReviewNotesForAgent({
  notes,
  content,
  linesOf,
  writeClipboardText
}: {
  notes: readonly MarkdownReviewNote[]
  content: string
  linesOf?: LinesOfNote
  writeClipboardText: MarkdownReviewNoteClipboardWriter
}): Promise<boolean> {
  if (notes.length === 0) {
    return false
  }

  await writeClipboardText(formatMarkdownReviewNotes(notes, content, { linesOf }))
  return true
}
