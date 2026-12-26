import { createPortal } from 'react-dom'
import {
  MarkdownPositionEditor,
  useMarkdownPositionChange
} from '../../markdown-review-anchor-recovery/MarkdownPositionEditor'
import { useReaderDocument } from '../reader-document'
import { SiblingDocuments } from '../documents/SiblingDocuments'
import { NoteBubbles } from '../notes/NoteBubbles'
import { RichDocumentInfo } from './RichDocumentInfo'
import { RichSelectionActions } from './RichSelectionActions'
import { useRichReaderView } from './use-rich-reader-view'

type View = Parameters<typeof useRichReaderView>[0]

/** What a reader adds to the text of the editor. */
export function RichReaderParts({
  isWriting,
  onComment,
  ...view
}: Omit<View, 'filePath' | 'onMove' | 'isMoving'> & {
  /** A new note is being written. */
  isWriting: boolean
  onComment: () => void
}): React.JSX.Element {
  const { editor, scrollContainerRef, lineOffset, canAnnotate, owner, comments } = view
  const file = useReaderDocument()?.file
  const filePath = file?.filePath ?? ''
  const move = useMarkdownPositionChange(owner, filePath, comments)
  useRichReaderView({
    ...view,
    filePath,
    onMove: move.start,
    isMoving: isWriting || move.note !== null
  })
  const shell = move.note && editor.view.dom.closest('.rich-markdown-editor-shell')
  return (
    <>
      <RichDocumentInfo editor={editor} />
      <SiblingDocuments />
      <NoteBubbles />
      <RichSelectionActions
        editor={editor}
        scrollContainerRef={scrollContainerRef}
        worktreeId={file?.worktreeId ?? ''}
        relativePath={file?.relativePath}
        lineOffset={lineOffset}
        onComment={canAnnotate && !move.note ? onComment : undefined}
      />
      {move.note && owner && shell && !isWriting
        ? createPortal(
            <MarkdownPositionEditor
              key={move.note.id}
              owner={owner}
              comment={move.note}
              notes={comments}
              editor={editor}
              offset={lineOffset}
              onCancel={move.cancel}
            />,
            shell
          )
        : null}
    </>
  )
}
