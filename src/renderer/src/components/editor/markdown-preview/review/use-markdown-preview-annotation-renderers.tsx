import { BlockNotes, BlocksBeside } from '@/markdown-embed-blocks/NotesBeside'
import { MarkdownPositionActions } from '../../../markdown-review-anchor-recovery/MarkdownPositionEditor'
import { getMarkdownReviewAnchorLabel } from '../../../markdown-review-anchor-recovery/review-anchor-position'
import { captureCopy } from '../../../markdown-review-anchor-recovery/preview-positions'
import {
  isOnItsText,
  linesOverBlocks,
  sayPositionIsNotSaved,
  startNoteDraft,
  type NoteDraft
} from '../../../markdown-review-anchor-recovery/note-draft'
import { useNoteFollowsContent } from '../../../markdown-review-anchor-recovery/use-open-note'
import { diffCommentOwnerKey } from '@/store/slices/diff-comments/diff-comment-owner'
import { cloneElement, isValidElement, useCallback, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { Check, Copy, Plus } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/class-names'
import { ComposerPlace } from '../../../markdown-reader/preview/ComposerPlace'
import { deliverNotes } from '../../../markdown-reader/notes/deliver-notes'
import { useReaderSession } from '../../../markdown-reader/reader-session'
import type { DiffComment } from '../../../../../../shared/file-review/diff-comment-types'
import '@/components/markdown-preview-narrow-spacing/markdown-preview-narrow-spacing.css'
import {
  formatMarkdownReviewCardQuote,
  getMarkdownReviewCardQuote,
  getMarkdownReviewHighlightedText,
  type MarkdownReviewNote
} from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { DiffCommentCard } from '../../../diff-comments/DiffCommentCard'
import {
  MarkdownPreviewAnnotationComposer,
  MarkdownPreviewSingleNoteSendMenu
} from './MarkdownPreviewAnnotationComposer'
import {
  getMarkdownPreviewAnnotationQuote,
  getMarkdownPreviewBlockRange
} from './markdown-preview-block-model'
import { getMarkdownAnnotationSelectedText } from './markdown-preview-annotation-shortcut'
import type {
  MarkdownPreviewBlockRange,
  MarkdownPreviewPositionNode
} from '../render-tree/markdown-preview-types'
import type { MarkdownPreviewFoundation } from '../surface/use-markdown-preview-foundation'
import type { MarkdownPreviewReviewActions } from './use-markdown-preview-review-actions'

type PlacedNode = MarkdownPreviewPositionNode & { position?: { start?: { column?: number } } }

/** A reader lists the notes on its side. */
const LISTED_ELSEWHERE: DiffComment[] = []

/** What has blocks in it that have notes of their own. */
const AROUND_BLOCKS = new Set(['table', 'blockquote'])

export function useMarkdownPreviewAnnotationRenderers({
  foundation,
  reviewActions,
  filePath,
  content,
  markdownAnnotationsEnabled
}: {
  foundation: MarkdownPreviewFoundation
  reviewActions: MarkdownPreviewReviewActions
  filePath: string
  content: string
  markdownAnnotationsEnabled: boolean
}) {
  const {
    commentOwner,
    sourceRelativePath,
    openNote,
    keepOpenNoteOn,
    closeOpenNote,
    activeAnnotationBlockKey,
    setActiveAnnotationBlockKey,
    annotationSelection,
    setAnnotationSelection,
    activeReviewCommentId,
    attentionReviewCommentId,
    addDiffComment,
    copiedReviewNoteId,
    deleteDiffComment,
    renderedContent,
    updateDiffComment
  } = foundation
  const readerSession = useReaderSession()
  const isInReader = readerSession !== null
  const { handleAnnotatedMarkdownBlockClick, handleCopyMarkdownReviewNote } = reviewActions
  const placedComments = reviewActions.getMarkdownCommentsForRange
  const getMarkdownCommentsForRange = useCallback<typeof placedComments>(
    (range, key) => (isInReader ? LISTED_ELSEWHERE : placedComments(range, key)),
    [isInReader, placedComments]
  )

  const draft = useRef<NoteDraft | null>(null)
  const { rootRef } = foundation
  const { positions, move } = reviewActions
  useNoteFollowsContent(content, openNote, keepOpenNoteOn)
  const renderAnnotationControls = useCallback(
    (
      range: MarkdownPreviewBlockRange,
      blockKey: string,
      annotationQuote?: string
    ): React.ReactNode => {
      if (!commentOwner || sourceRelativePath === null || !markdownAnnotationsEnabled) {
        return null
      }
      const commentsForBlock = getMarkdownCommentsForRange(range, blockKey)
      const startLine = range.startLine === range.endLine ? undefined : range.startLine
      const open = openNote?.blockKey === blockKey ? openNote : null
      const openedOn = open?.openedOn ?? blockKey
      const activeSelectedText =
        annotationSelection?.blockKey === openedOn ? annotationSelection.selectedText : undefined

      const draftKeyOf = (key: string) =>
        JSON.stringify([diffCommentOwnerKey(commentOwner), sourceRelativePath, key])
      const draftKey = draftKeyOf(openedOn)
      const placeNow = () => ({
        root: rootRef?.current,
        blockKey,
        content,
        quote: annotationQuote
      })
      const startDraft = (key: string, selectedText?: string) =>
        (draft.current = startNoteDraft(draftKeyOf(key), placeNow(), selectedText))
      const handleSubmit = async (body: string): Promise<boolean> => {
        const started =
          draft.current?.key === draftKey ? draft.current : startDraft(openedOn, activeSelectedText)
        const captured = started.target
        if (!isOnItsText(started, placeNow())) {
          sayPositionIsNotSaved()
          return false
        }
        const selectedText =
          activeSelectedText ??
          captured?.selectedText ??
          annotationQuote ??
          getMarkdownReviewHighlightedText(content, { startLine, lineNumber: range.endLine })
        const markdownAnchor =
          captured?.markdownAnchor ?? captureCopy(rootRef?.current, blockKey, selectedText, content)
        const result = await addDiffComment(
          commentOwner,
          {
            worktreeId: commentOwner.worktreeId,
            filePath: sourceRelativePath,
            source: 'markdown',
            markdownAnchor,
            startLine,
            lineNumber: range.endLine,
            ...linesOverBlocks(started, placeNow()),
            ...(selectedText ? { selectedText } : {}),
            body,
            side: 'modified'
          },
          ...(markdownAnchor ? [started.operationId] : [])
        )
        if (result) {
          // Another composer may have been opened while this one was saving.
          if (draft.current === started) {
            draft.current = null
          }
          closeOpenNote(open?.written)
          readerSession?.update({ activeNoteId: result.id })
          return true
        }
        // The composer keeps the draft for retry.
        if (!markdownAnchor) {
          toast.error(
            translate('auto.components.editor.diffCommentSaveFailed', 'Failed to save comment')
          )
        }
        return false
      }

      return (
        // Mark transient review controls for both PDF scrubbing and export CSS because they render inside the document subtree.
        <BlockNotes hasNotes={commentsForBlock.length > 0}>
          {range.startLine > 0 && !move?.note ? (
            <button
              type="button"
              className="markdown-annotation-add"
              aria-label={translate(
                'auto.components.editor.MarkdownPreview.13f94d760c',
                'Add note'
              )}
              title={translate('auto.components.editor.MarkdownPreview.13f94d760c', 'Add note')}
              // Keep the text selection so the click below can quote it.
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                const block = event.currentTarget.closest('[data-annotation-block-key]')
                const selectedText = block
                  ? getMarkdownAnnotationSelectedText(block, window.getSelection())
                  : undefined
                const started = draft.current?.key === draftKey ? draft.current : null
                // One whose text is gone is put on what is there now, not closed.
                const isMeantAnew =
                  Boolean(selectedText) || (started !== null && !isOnItsText(started, placeNow()))
                startDraft(blockKey, selectedText)
                setAnnotationSelection(selectedText ? { blockKey, selectedText } : null)
                setActiveAnnotationBlockKey((current) =>
                  current === blockKey && !isMeantAnew ? null : blockKey
                )
              }}
            >
              <Plus className="size-3" />
            </button>
          ) : null}
          {open ? (
            <ComposerPlace key={draftKey}>
              <MarkdownPreviewAnnotationComposer
                written={open.written}
                lineNumber={range.endLine}
                startLine={startLine}
                quote={
                  formatMarkdownReviewCardQuote(activeSelectedText ?? annotationQuote) ??
                  getMarkdownReviewCardQuote(content, { startLine, lineNumber: range.endLine })
                }
                onCancel={() => {
                  draft.current = null
                  setActiveAnnotationBlockKey(null)
                }}
                onSubmit={handleSubmit}
              />
            </ComposerPlace>
          ) : null}
          <div className="markdown-annotation-note-stack">
            {commentsForBlock.map((comment) => (
              <div
                key={`${diffCommentOwnerKey(commentOwner)}:${comment.id}`}
                data-markdown-review-note-id={comment.id}
                data-anchor-state={positions.get(comment.id)?.state}
                className={`markdown-annotation-card ${
                  activeReviewCommentId === comment.id ? 'is-active' : ''
                } ${attentionReviewCommentId === comment.id ? 'is-attention' : ''}`.trim()}
              >
                <DiffCommentCard
                  editRevision={comment}
                  lineNumber={comment.lineNumber}
                  startLine={comment.startLine}
                  label={getMarkdownReviewAnchorLabel(
                    positions.get(comment.id)?.state !== 'exact',
                    positions.get(comment.id)?.state
                  )}
                  quote={formatMarkdownReviewCardQuote(comment.selectedText)}
                  body={comment.body}
                  sentAt={comment.sentAt}
                  onDelete={() =>
                    void (commentOwner && deleteDiffComment(commentOwner, comment.id, comment))
                  }
                  onSubmitEdit={(body) =>
                    commentOwner
                      ? updateDiffComment(commentOwner, comment.id, body, undefined, comment)
                      : Promise.resolve(false)
                  }
                  headerActions={
                    <>
                      <button
                        type="button"
                        className="orca-diff-comment-pill-btn"
                        title={
                          copiedReviewNoteId === comment.id
                            ? translate(
                                'auto.components.editor.MarkdownPreview.94b520a96a',
                                'Copied note'
                              )
                            : translate(
                                'auto.components.editor.MarkdownPreview.f961e94057',
                                'Copy note for agent'
                              )
                        }
                        aria-label={
                          copiedReviewNoteId === comment.id
                            ? translate(
                                'auto.components.editor.MarkdownPreview.94b520a96a',
                                'Copied note'
                              )
                            : translate(
                                'auto.components.editor.MarkdownPreview.f961e94057',
                                'Copy note for agent'
                              )
                        }
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          void handleCopyMarkdownReviewNote(comment as MarkdownReviewNote)
                        }}
                      >
                        {copiedReviewNoteId === comment.id ? (
                          <Check className="size-3" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                      </button>
                      <MarkdownPreviewSingleNoteSendMenu
                        owner={commentOwner}
                        worktreeId={commentOwner.worktreeId}
                        filePath={filePath}
                        content={renderedContent}
                        note={comment as MarkdownReviewNote}
                        modeSlot="preview-inline"
                        onDelivered={(notes, to) => deliverNotes(commentOwner, notes, to)}
                      />
                    </>
                  }
                />
                <MarkdownPositionActions
                  comment={comment}
                  start={move.start}
                  disabled={Boolean(move.note || openNote)}
                />
              </div>
            ))}
          </div>
        </BlockNotes>
      )
    },
    [
      move,
      positions,
      rootRef,
      openNote,
      closeOpenNote,
      readerSession,
      activeReviewCommentId,
      attentionReviewCommentId,
      addDiffComment,
      annotationSelection,
      setAnnotationSelection,
      copiedReviewNoteId,
      deleteDiffComment,
      filePath,
      getMarkdownCommentsForRange,
      handleCopyMarkdownReviewNote,
      markdownAnnotationsEnabled,
      content,
      renderedContent,
      setActiveAnnotationBlockKey,
      sourceRelativePath,
      commentOwner,
      updateDiffComment
    ]
  )

  const wrapAnnotatedBlock = useCallback(
    (
      tagName: string,
      node: PlacedNode | undefined,
      rendered: React.ReactNode,
      /** What a note on it quotes when it has no words of its own. */
      quote?: string
    ): React.ReactNode => {
      const range = getMarkdownPreviewBlockRange(node)
      if (!range) {
        return rendered
      }
      const lines = `${tagName}:${range.startLine}-${range.endLine}`
      // The cells of a table can be on one line.
      const blockKey = quote ? `${lines}:${node?.position?.start?.column}` : lines
      const controls = renderAnnotationControls(
        range,
        blockKey,
        quote ?? getMarkdownPreviewAnnotationQuote(rendered)
      )
      if (!controls) {
        // Without review controls there is no wrapper, so the block itself names its source lines;
        // a component that doesn't forward them (a callout) falls back to path and text.
        return isValidElement<Record<string, unknown>>(rendered)
          ? cloneElement(rendered, {
              'data-source-line': range.startLine,
              'data-source-end-line': range.endLine
            })
          : rendered
      }
      return (
        <div
          className={cn(
            'markdown-annotation-block',
            getMarkdownCommentsForRange(range, blockKey).length > 0 && 'has-review-notes',
            activeAnnotationBlockKey === blockKey && 'is-adding-note'
          )}
          data-source-line={range.startLine}
          data-source-end-line={range.endLine}
          data-annotation-block-key={blockKey}
          data-annotation-quote={quote}
          data-notes-beside={AROUND_BLOCKS.has(tagName) ? tagName : undefined}
          onClick={(event) => handleAnnotatedMarkdownBlockClick(range, event)}
        >
          {AROUND_BLOCKS.has(tagName) ? <BlocksBeside>{rendered}</BlocksBeside> : rendered}
          {controls}
        </div>
      )
    },
    [
      activeAnnotationBlockKey,
      getMarkdownCommentsForRange,
      handleAnnotatedMarkdownBlockClick,
      renderAnnotationControls
    ]
  )

  const canAnnotate = markdownAnnotationsEnabled && foundation.canShowReviewTools

  return useMemo(
    () => ({
      activeAnnotationBlockKey,
      canAnnotate,
      renderAnnotationControls,
      wrapAnnotatedBlock,
      getMarkdownCommentsForRange,
      handleAnnotatedMarkdownBlockClick
    }),
    [
      activeAnnotationBlockKey,
      canAnnotate,
      getMarkdownCommentsForRange,
      handleAnnotatedMarkdownBlockClick,
      renderAnnotationControls,
      wrapAnnotatedBlock
    ]
  )
}

export type MarkdownPreviewAnnotationRenderers = ReturnType<
  typeof useMarkdownPreviewAnnotationRenderers
>
