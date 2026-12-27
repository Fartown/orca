import { useMarkdownPreviewAnnotations } from '../editor/markdown-preview/review/markdown-preview-annotation-context'
import type { MarkdownPreviewReviewActions } from '../editor/markdown-preview/review/use-markdown-preview-review-actions'
import { MarkdownPositionEditor } from './MarkdownPositionEditor'

const unresolved = { startLine: 0, endLine: 0 }
export function MarkdownPreviewPositionPanel({
  reviewActions,
  editor = false
}: {
  reviewActions: MarkdownPreviewReviewActions
  editor?: boolean
}) {
  const { renderAnnotationControls } = useMarkdownPreviewAnnotations()
  const { move, owner, comments, readSelection, getMarkdownCommentsForRange } = reviewActions
  if (!owner) {
    return null
  }
  if (editor) {
    return move.note ? (
      <MarkdownPositionEditor
        key={move.note.id}
        comment={move.note}
        notes={comments}
        owner={owner}
        readSelection={readSelection}
        onCancel={move.cancel}
      />
    ) : null
  }
  if (!getMarkdownCommentsForRange(unresolved).length) {
    return null
  }
  return (
    <aside className="ml-auto mb-3 max-w-xs" data-orca-export-hide="true">
      {renderAnnotationControls(unresolved, 'unresolved')}
    </aside>
  )
}
