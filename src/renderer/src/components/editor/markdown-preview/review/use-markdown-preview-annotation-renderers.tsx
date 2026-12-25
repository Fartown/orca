import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { BlockNotes, BlocksBeside } from '@/markdown-embed-blocks/NotesBeside'
import { MarkdownPositionActions } from '../../../markdown-review-anchor-recovery/MarkdownPositionEditor'
import { getMarkdownReviewAnchorLabel } from '../../../markdown-review-anchor-recovery/review-anchor-position'
import { captureCopy } from '../../../markdown-review-anchor-recovery/preview-positions'
import {
  matchesPreviewDraft,
  readMarkdownPreviewSelection
} from '../../../markdown-review-anchor-recovery/preview-document'
import { diffCommentOwnerKey } from '@/store/slices/diff-comments/diff-comment-owner'
import { cloneElement, isValidElement, useCallback, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { Check, Copy, Plus } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/class-names'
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
    activeAnnotationBlockKey,
    setActiveAnnotationBlockKey,
    annotationSelection,
    setAnnotationSelection,
    activeReviewCommentId,
    attentionReviewCommentId,
    addDiffComment,
    clearDeliveredDiffComments,
    copiedReviewNoteId,
    deleteDiffComment,
    renderedContent,
    updateDiffComment
  } = foundation
  const {
    getMarkdownCommentsForRange,
    handleAnnotatedMarkdownBlockClick,
    handleCopyMarkdownReviewNote
  } = reviewActions

  const draft = useRef<{
    key: string
    content: string
    quote?: string
    target: ReturnType<typeof readMarkdownPreviewSelection>
    operationId: string
  } | null>(null)
  const { rootRef } = foundation
  const { positions, move } = reviewActions
  const renderAnnotationControls = useCallback(
    (
      range: MarkdownPreviewBlockRange,
      blockKey: string,
      annotationQuote?: string
    ): React.ReactNode => {
      if (!commentOwner || sourceRelativePath === null) {
        return null
      }
      if (!markdownAnnotationsEnabled) {
        return null
      }
      const commentsForBlock = getMarkdownCommentsForRange(range, blockKey)
      const startLine = range.startLine === range.endLine ? undefined : range.startLine
      const activeSelectedText =
        annotationSelection?.blockKey === blockKey ? annotationSelection.selectedText : undefined

      const draftKey = JSON.stringify([
        diffCommentOwnerKey(commentOwner),
        sourceRelativePath,
        blockKey
      ])
      const startDraft = (selectedText?: string) =>
        (draft.current = {
          key: draftKey,
          content,
          quote: annotationQuote,
          target: readMarkdownPreviewSelection(rootRef?.current, blockKey, selectedText),
          operationId: createNonSecureContextUuid()
        })
      const handleSubmit = async (body: string): Promise<boolean> => {
        const started =
          draft.current?.key === draftKey ? draft.current : startDraft(activeSelectedText)
        const captured = started.target
        if (
          started.content !== content &&
          (captured
            ? !matchesPreviewDraft(rootRef?.current, blockKey, captured)
            : started.quote !== annotationQuote)
        ) {
          toast.error(
            translate(
              'markdownReviewAnchorRecovery.failed',
              'Position not saved. Check the note and select the text again.'
            )
          )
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
            ...(selectedText ? { selectedText } : {}),
            body,
            side: 'modified'
          },
          ...(markdownAnchor ? [started.operationId] : [])
        )
        if (result) {
          draft.current = null
          setActiveAnnotationBlockKey(null)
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
                startDraft(selectedText)
                setAnnotationSelection(selectedText ? { blockKey, selectedText } : null)
                setActiveAnnotationBlockKey((current) => (current === blockKey ? null : blockKey))
              }}
            >
              <Plus className="size-3" />
            </button>
          ) : null}
          {activeAnnotationBlockKey === blockKey ? (
            <MarkdownPreviewAnnotationComposer
              key={draftKey}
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
                        onDelivered={(notes) =>
                          void (commentOwner && clearDeliveredDiffComments(commentOwner, notes))
                        }
                      />
                    </>
                  }
                />
                <MarkdownPositionActions
                  comment={comment}
                  start={move.start}
                  disabled={Boolean(move.note || activeAnnotationBlockKey)}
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
      activeAnnotationBlockKey,
      activeReviewCommentId,
      attentionReviewCommentId,
      addDiffComment,
      annotationSelection,
      setAnnotationSelection,
      clearDeliveredDiffComments,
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
          data-notes-beside={tagName === 'table' ? tagName : undefined}
          onClick={(event) => handleAnnotatedMarkdownBlockClick(range, event)}
        >
          {tagName === 'table' ? <BlocksBeside>{rendered}</BlocksBeside> : rendered}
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
