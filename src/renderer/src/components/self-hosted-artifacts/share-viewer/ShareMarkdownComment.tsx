import { useEffect, useRef } from 'react'
import { LocateFixed } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DiffCommentCard } from '@/components/diff-comments/DiffCommentCard'
import { formatMarkdownReviewCardQuote } from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { getIntlLocale } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import type { ArtifactShareComment } from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { newOperationId } from '../html-comments/html-comment-surface'
import { ReviewCommentComposer } from './ReviewCommentComposer'
import { SHARE_DRAFT_PLACEMENT_ID, useShareCommentPlacements } from './ShareCommentPlacements'
import { useShareComments, type ShareCommentDraft } from './share-viewer-comments-state'
import { usePositionLabel } from './use-position-label'

export function formatCommentTime(createdAt: string, compact = false): string {
  return new Intl.DateTimeFormat(getIntlLocale(), {
    month: compact ? 'numeric' : 'short',
    day: 'numeric',
    hourCycle: compact ? 'h23' : undefined,
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(createdAt))
}

export function ShareCommentCard({
  comment,
  onContentResize
}: {
  comment: ArtifactShareComment
  onContentResize?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { editComment, deleteComment, moveComment, moving, draft } = useShareComments()
  const placement = useShareCommentPlacements().get(comment.id)
  const state =
    placement?.kind === 'unresolved' ? placement.reason : placement ? 'exact' : undefined
  const label = usePositionLabel(state)
  const action = t('auto.components.selfHostedArtifacts.shareViewer.reselect', 'Change position')
  const original = comment.anchorContext?.markdown?.original
  const version = comment.updatedAt ?? comment.createdAt
  return (
    <div data-markdown-position={state} title={formatCommentTime(version)}>
      <DiffCommentCard
        lineNumber={comment.endLine}
        startLine={comment.startLine === comment.endLine ? undefined : comment.startLine}
        label={null}
        author={label ?? formatCommentTime(version, true)}
        quote={formatMarkdownReviewCardQuote(comment.quote)}
        body={comment.body}
        headerActions={
          <button
            type="button"
            title={action}
            aria-label={action}
            disabled={!!moving || !!draft}
            className="orca-diff-comment-pill-btn"
            onClick={() => {
              window.getSelection()?.removeAllRanges()
              moveComment(comment)
            }}
          >
            <LocateFixed className="size-3.5" />
          </button>
        }
        onDelete={() => void deleteComment(comment.id, version)}
        onSubmitEdit={(body) => editComment(comment.id, body, version)}
        onContentResize={onContentResize}
        observeRenderedSize={onContentResize !== undefined}
      />
      {original && (
        <details
          className="px-2 text-xs text-muted-foreground"
          onClick={(event) => event.stopPropagation()}
        >
          <summary className="cursor-pointer">
            {t(
              'auto.components.selfHostedArtifacts.shareViewer.originalSelection',
              'Original selection'
            )}
          </summary>
          <p className="break-words">
            L{original.startLine}
            {original.endLine !== original.startLine ? `–${original.endLine}` : ''} ·{' '}
            {original.quote}
          </p>
        </details>
      )}
    </div>
  )
}

export function MarkdownMoveHint(): React.JSX.Element | null {
  const { moving, draft, cancelDraft } = useShareComments()
  const t = useTranslate()
  const picking = !!moving && !draft
  useEffect(() => {
    if (!picking) {
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing) {
        cancelDraft()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [picking, cancelDraft])
  if (!picking) {
    return null
  }
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-2 border-b border-border bg-muted px-3 py-1 text-sm"
    >
      <span>
        {t(
          'auto.components.selfHostedArtifacts.shareViewer.markdownMoveHint',
          'Select text or choose a paragraph to move this comment.'
        )}
      </span>
      <Button variant="ghost" size="sm" onClick={cancelDraft}>
        {t('auto.components.selfHostedArtifacts.shareViewer.commentCancel', 'Cancel')}
      </Button>
    </div>
  )
}

export function ShareCommentComposer(): React.JSX.Element {
  const { submit, editComment, cancelDraft, draft, moving } = useShareComments()
  const retry = useRef<{ id: string; body: string; target: ShareCommentDraft } | null>(null)
  const placement = useShareCommentPlacements().get(SHARE_DRAFT_PLACEMENT_ID)
  return (
    <ReviewCommentComposer
      cancelDraft={cancelDraft}
      draft={draft}
      moving={moving ? 'public' : undefined}
      initialBody={moving?.body}
      submit={async (body) => {
        if (!draft || !placement || placement.kind === 'unresolved') {
          return 'target-changed'
        }
        if (moving) {
          const saved = await editComment(
            moving.id,
            moving.body,
            moving.updatedAt ?? moving.createdAt,
            draft
          )
          if (!saved) {
            return 'conflict'
          }
          cancelDraft()
          return moving
        }
        if (retry.current?.body !== body || retry.current.target !== draft) {
          retry.current = { id: newOperationId(), body, target: draft }
        }
        return submit(body, draft, retry.current.id)
      }}
    />
  )
}
