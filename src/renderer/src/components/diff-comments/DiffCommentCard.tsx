import { useReviewNoteEdit } from '../markdown-review-anchor-recovery/MarkdownReviewDrafts'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { sameReviewNoteRevision } from '../../../../shared/file-review/diff-comment-mutation'
import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import { CornerDownLeft, Pencil, Trash } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { getDiffCommentLineMetaLabel } from './diff-comment-line-meta-label'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { useActiveEditorTransientDraft } from './active-diff-comment-drafts'
import { DiffCommentQuote } from './DiffCommentQuote'

// Render note cards in per-zone React roots; keep persisted DiffComment names while UI says Note to distinguish PR review comments.

type Props = {
  lineNumber: number
  startLine?: number
  label?: string | null
  quote?: string
  body: string
  sentAt?: number
  author?: string
  createdAtLabel?: string
  url?: string
  onDelete?: () => void
  // Monaco zones do not auto-measure; notify the decorator when wrapping/growth needs a new heightInPx.
  onContentResize?: () => void
  observeRenderedSize?: boolean
  editRevision?: DiffComment
  editDeleted?: boolean
  onEditingChange?: (editing: boolean) => void
  onSubmitEdit?: (body: string) => Promise<boolean>
  headerActions?: ReactNode
}

function resizeDiffCommentTextarea(textarea: HTMLTextAreaElement): boolean {
  const previousHeight = textarea.style.height
  textarea.style.height = 'auto'
  textarea.style.height = `${Math.min(textarea.scrollHeight, 240)}px`
  return textarea.style.height !== previousHeight
}

export function DiffCommentCard({
  lineNumber,
  startLine,
  label,
  quote,
  body,
  sentAt,
  author,
  createdAtLabel,
  url,
  onDelete,
  onContentResize,
  observeRenderedSize,
  editRevision,
  editDeleted,
  onEditingChange,
  onSubmitEdit,
  headerActions
}: Props): React.JSX.Element {
  const t = useTranslate()
  // Zone cards live in separate React roots, so subscribe directly to language changes.
  useUiLanguageRevision()
  const [edit, setEdit] = useReviewNoteEdit(editRevision)
  const editing = Boolean(edit)
  const submitting = edit?.submitting ?? false
  const draft = edit?.text ?? body
  const cardRef = useRef<HTMLDivElement | null>(null)
  useActiveEditorTransientDraft(editing, cardRef)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const resizeAfterCloseRef = useRef(false)
  const observesRenderedSize = observeRenderedSize === true && onContentResize !== undefined

  // Read the latest resize callback without rerunning edit layout; fresh parent arrows would move the caret to the end mid-edit.
  const onContentResizeRef = useRef(onContentResize)
  onContentResizeRef.current = onContentResize

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || !observesRenderedSize) {
      return
    }
    onContentResizeRef.current?.()
    let frameId: number | null = null
    const notifyResize = (): void => {
      if (frameId !== null) {
        return
      }
      frameId = requestAnimationFrame(() => {
        frameId = null
        onContentResizeRef.current?.()
      })
    }
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    // Initial Monaco estimates miss narrow-pane wrapping; observe actual card height in both diff layouts.
    const observer = new ResizeObserver(() => notifyResize())
    observer.observe(card)
    return () => {
      observer.disconnect()
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
    }
  }, [observesRenderedSize])

  // Measure the newly edited textarea before paint so its view zone cannot jump on the next frame.
  useLayoutEffect(() => {
    if (!editing) {
      if (resizeAfterCloseRef.current) {
        resizeAfterCloseRef.current = false
        onContentResizeRef.current?.()
      }
      return
    }
    const el = textareaRef.current
    if (!el) {
      return
    }
    resizeDiffCommentTextarea(el)
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
    onContentResizeRef.current?.()
  }, [editing])

  const handleStartEdit = (): void => {
    setEdit({ base: editRevision, text: body, submitting: false })
    onEditingChange?.(true)
  }

  const handleCancel = (): void => {
    resizeAfterCloseRef.current = true
    setEdit(undefined)
    onEditingChange?.(false)
  }

  const editLabel = t('auto.components.diff.comments.DiffCommentCard.cad3384faa', 'Edit note')
  const deleteLabel = t('auto.components.diff.comments.DiffCommentCard.cce596969e', 'Delete note')
  const trimmedDraft = draft.trim()
  const stale =
    editDeleted || (edit?.base && editRevision && !sameReviewNoteRevision(edit.base, editRevision))
  const canSubmit = !stale && !submitting && trimmedDraft.length > 0 && trimmedDraft !== body
  const lineLabel =
    label === undefined ? getDiffCommentLineMetaLabel({ lineNumber, startLine }, t) : label
  const metaText = [
    author || t('auto.components.diff.comments.DiffCommentCard.noteAuthorFallback', 'Note'),
    lineLabel,
    createdAtLabel ||
      (sentAt ? t('auto.components.diff.comments.DiffCommentCard.sentMeta', 'sent') : null)
  ]
    .filter(Boolean)
    .join(' ')

  const handleSubmit = async (): Promise<void> => {
    if (!edit || !canSubmit || !onSubmitEdit) {
      return
    }
    setEdit({ ...edit, submitting: true })
    try {
      if (await onSubmitEdit(trimmedDraft)) {
        handleCancel()
        return
      }
    } catch (err) {
      console.error('Failed to submit diff comment edit:', err)
    }
    setEdit(edit)
  }

  return (
    <div ref={cardRef} className="orca-diff-comment-card">
      <div className="orca-diff-comment-content-col">
        {/* Header Row */}
        <div className="orca-diff-comment-header">
          <div className="orca-diff-comment-meta-group">{metaText}</div>

          {/* Action buttons pill (only shown if not editing) */}
          {!editing && (
            <div
              className="orca-diff-comment-actions-pill"
              onMouseDown={(ev) => ev.stopPropagation()}
            >
              {headerActions}
              {headerActions && (url || onSubmitEdit || onDelete) && (
                <span className="orca-diff-comment-pill-divider" />
              )}
              {url && (
                <>
                  <button
                    type="button"
                    className="orca-diff-comment-pill-btn"
                    title={t(
                      'auto.components.diff.comments.DiffCommentCard.508ee678a5',
                      'Open in browser'
                    )}
                    aria-label={t(
                      'auto.components.diff.comments.DiffCommentCard.508ee678a5',
                      'Open in browser'
                    )}
                    onClick={(ev) => {
                      ev.preventDefault()
                      ev.stopPropagation()
                      openAppHttpLink(url, { event: ev })
                    }}
                  >
                    {t('auto.components.diff.comments.DiffCommentCard.6978871a3d', 'Open')}
                  </button>
                  {(onSubmitEdit || onDelete) && (
                    <span className="orca-diff-comment-pill-divider" />
                  )}
                </>
              )}
              {onSubmitEdit && (
                <>
                  <button
                    type="button"
                    className="orca-diff-comment-pill-btn"
                    title={editLabel}
                    aria-label={editLabel}
                    onClick={(ev) => {
                      ev.preventDefault()
                      ev.stopPropagation()
                      handleStartEdit()
                    }}
                  >
                    <Pencil className="size-3" />
                  </button>
                  {onDelete && <span className="orca-diff-comment-pill-divider" />}
                </>
              )}
              {onDelete && (
                <button
                  type="button"
                  className="orca-diff-comment-pill-btn orca-diff-comment-pill-btn-danger"
                  title={deleteLabel}
                  aria-label={deleteLabel}
                  onClick={(ev) => {
                    ev.preventDefault()
                    ev.stopPropagation()
                    onDelete()
                  }}
                >
                  <Trash className="size-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Quote Block */}
        <DiffCommentQuote quote={quote} />

        {/* Body or Edit Mode */}
        {edit ? (
          <div className="flex flex-col gap-2 mt-1">
            <ImeTextarea
              ref={textareaRef}
              aria-label={editLabel}
              className="orca-diff-comment-popover-textarea"
              value={draft}
              readOnly={submitting || editDeleted}
              onChange={(e) => {
                setEdit({ ...edit, text: e.target.value })
                // Why: rich-review layout measures every note; skip it when this card stayed put.
                if (resizeDiffCommentTextarea(e.currentTarget)) {
                  onContentResizeRef.current?.()
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  if (submitting) {
                    return
                  }
                  handleCancel()
                  return
                }
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey && !e.altKey) {
                  e.preventDefault()
                  if (!canSubmit) {
                    return
                  }
                  void handleSubmit()
                }
              }}
              rows={3}
            />
            {stale && !submitting ? (
              <div role="alert" className="text-destructive text-xs">
                {editDeleted
                  ? t(
                      'markdownReviewAnchorRecovery.editDeleted',
                      'This comment was deleted. Copy your draft before canceling.'
                    )
                  : t(
                      'markdownReviewAnchorRecovery.editConflict',
                      'The comment changed. Copy your draft before canceling to review the latest version.'
                    )}
              </div>
            ) : null}
            <div className="orca-diff-comment-popover-footer">
              <Button variant="ghost" size="sm" onClick={handleCancel} disabled={submitting}>
                {t('auto.components.diff.comments.DiffCommentCard.0203bed775', 'Cancel')}
              </Button>
              <Button
                size="sm"
                onClick={() => void handleSubmit()}
                disabled={!canSubmit}
                title={
                  submitting
                    ? t('auto.components.diff.comments.DiffCommentCard.bb0a55f856', 'Saving…')
                    : undefined
                }
              >
                {t('auto.components.diff.comments.DiffCommentCard.109a791e7b', 'Save')}
                <CornerDownLeft className="ml-1 size-3 opacity-70" />
              </Button>
            </div>
          </div>
        ) : (
          <div className="orca-diff-comment-body">{body}</div>
        )}
      </div>
    </div>
  )
}
