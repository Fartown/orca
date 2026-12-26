import { useCallback, useState } from 'react'
import { createStore, useStore } from 'zustand'
import { CornerDownLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import { formatMarkdownReviewCardQuote } from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { SHARE_COMMENT_CHROME_ATTRIBUTE } from './share-comment-blocks'
import type { ShareCommentPostError } from './share-viewer-comments-client'

export type ComposerError = ShareCommentPostError | 'local' | 'target-changed'

export function postErrorMessage(error: ComposerError, t: Translate): string {
  switch (error) {
    case 'document-changed':
      return t(
        'auto.components.selfHostedArtifacts.shareViewer.documentChanged',
        'The document changed. Refresh the page and select the text again.'
      )
    case 'target-changed':
      return t(
        'auto.components.selfHostedArtifacts.shareViewer.targetChanged',
        'The selection could not be verified. Choose a new position or try again.'
      )
    case 'conflict':
      return t(
        'auto.components.selfHostedArtifacts.shareViewer.postConflict',
        'This submission is no longer valid. Check the comments before submitting again.'
      )
    case 'local':
      return t('auto.components.editor.diffCommentSaveFailed', 'Failed to save comment')
    case 'rate-limited':
      return t(
        'auto.components.selfHostedArtifacts.shareViewer.commentRateLimited',
        'Too many comments in a short time. Try again in a minute.'
      )
    case 'too-many-comments':
      return t(
        'auto.components.selfHostedArtifacts.shareViewer.commentLimit',
        'This file has reached its comment limit.'
      )
    case 'failed':
      return t(
        'auto.components.selfHostedArtifacts.shareViewer.commentFailed',
        "Couldn't save the comment. Check that the link still opens, then try again."
      )
  }
}

type CommentInput = {
  body: string
  submitting: boolean
  error: ComposerError | null
  retry?: { id: string; body: string }
}

export function createCommentEditor(body = '') {
  return createStore<CommentInput>(() => ({ body, submitting: false, error: null }))
}

export function ReviewCommentComposer({
  editor: sharedEditor,
  submit,
  cancelDraft,
  draft,
  moving,
  initialBody = '',
  onBodyChange,
  onSubmitting
}: {
  submit: (body: string) => Promise<ComposerError | { id: string }>
  cancelDraft: () => void
  draft: { quote?: string } | null
  moving?: 'public' | 'private'
  editor?: ReturnType<typeof createCommentEditor>
  initialBody?: string
  onBodyChange?: (body: string) => void
  onSubmitting?: (saving: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [localEditor] = useState(() => createCommentEditor(initialBody))
  const editor = sharedEditor ?? localEditor
  const { body, submitting, error } = useStore(editor)
  const focusBodyRef = useCallback((textarea: HTMLTextAreaElement | null) => textarea?.focus(), [])
  const canSubmit = !submitting && body.trim().length > 0
  const quote = formatMarkdownReviewCardQuote(draft?.quote)

  const send = async (): Promise<void> => {
    if (!canSubmit || editor.getState().submitting) {
      return
    }
    editor.setState({ submitting: true, error: null })
    onSubmitting?.(true)
    const result = await submit(body.trim()).catch(() => 'failed' as const)
    editor.setState({ submitting: false, error: typeof result === 'string' ? result : null })
    onSubmitting?.(false)
  }

  return (
    <div
      {...{ [SHARE_COMMENT_CHROME_ATTRIBUTE]: '' }}
      className="markdown-annotation-composer"
      onClick={(event) => event.stopPropagation()}
    >
      {quote ? (
        <div className="orca-diff-comment-quote mb-2">
          <div className="orca-diff-comment-quote-text">{quote}</div>
        </div>
      ) : null}
      <ImeTextarea
        ref={focusBodyRef}
        className="orca-diff-comment-popover-textarea"
        placeholder={t(
          'auto.components.selfHostedArtifacts.shareViewer.commentPlaceholder',
          'Add a comment'
        )}
        value={body}
        readOnly={submitting || !!moving}
        maxLength={4_000}
        rows={3}
        onChange={(event) => {
          editor.setState({ body: event.target.value })
          onBodyChange?.(event.target.value)
          const textarea = event.currentTarget
          textarea.style.height = 'auto'
          textarea.style.height = `${Math.min(textarea.scrollHeight, 240)}px`
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !submitting && !event.nativeEvent.isComposing) {
            event.preventDefault()
            cancelDraft()
            return
          }
          if (
            !moving &&
            event.key === 'Enter' &&
            !event.nativeEvent.isComposing &&
            !event.shiftKey
          ) {
            event.preventDefault()
            void send()
          }
        }}
      />
      {error ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {postErrorMessage(error, t)}
        </p>
      ) : null}
      <div className="orca-diff-comment-popover-footer">
        <Button variant="ghost" size="sm" onClick={cancelDraft} disabled={submitting}>
          {t('auto.components.selfHostedArtifacts.shareViewer.commentCancel', 'Cancel')}
        </Button>
        <Button size="sm" onClick={() => void send()} disabled={!canSubmit}>
          {submitting
            ? t('auto.components.selfHostedArtifacts.shareViewer.commentSaving', 'Saving…')
            : moving === 'public'
              ? t('auto.components.selfHostedArtifacts.shareViewer.movePublic', 'Move for everyone')
              : moving
                ? t('auto.components.selfHostedArtifacts.shareViewer.movePrivate', 'Move note')
                : t('auto.components.selfHostedArtifacts.shareViewer.commentSubmit', 'Comment')}
          {!submitting && <CornerDownLeft className="ml-1 size-3 opacity-70" />}
        </Button>
      </div>
    </div>
  )
}
