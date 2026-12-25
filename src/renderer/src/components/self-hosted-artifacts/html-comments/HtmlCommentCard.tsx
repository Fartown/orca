import { usePositionLabel } from '../share-viewer/use-position-label'
import { memo, useCallback, useMemo, useRef, useState } from 'react'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import { Button } from '@/components/ui/button'
import type { ShareCommentDraft } from '../share-viewer/share-viewer-comments-state'
import { toast } from 'sonner'
import { DiffCommentCard } from '@/components/diff-comments/DiffCommentCard'
import { useTranslate } from '@/i18n/use-translate'
import { formatMarkdownReviewCardQuote } from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import type { ArtifactShareComment } from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { formatCommentTime } from '../share-viewer/ShareMarkdownComment'
import type { HtmlPlacement } from './html-comment-surface'

export type HtmlCommentItem = ArtifactShareComment & {
  sentAt?: number
  privateRevision?: DiffComment
}
export type HtmlCommentActions = {
  onEdit: (
    original: HtmlCommentItem,
    body: string,
    position?: ShareCommentDraft
  ) => Promise<boolean>
  onDelete: (original: HtmlCommentItem) => Promise<boolean>
}

export function useHtmlExcerpt({
  quote,
  anchorContext
}: Pick<HtmlCommentItem, 'quote' | 'anchorContext'>): string | undefined {
  const t = useTranslate()
  if (anchorContext?.html?.element?.region) {
    return `${t('auto.components.selfHostedArtifacts.shareViewer.region', 'Image region')} · ${quote}`
  }
  const length = anchorContext?.html?.length
  if (quote && length && length > quote.length) {
    const label = t(
      'auto.components.selfHostedArtifacts.shareViewer.htmlExcerpt',
      'Excerpt ({{length}} characters)',
      { length }
    )
    return `${label} · ${quote}`
  }
  return quote
}

// Only keep the editor mounted. Removed notes must never re-enter the mark or send lists.
export function useRetainedHtmlEdits(comments: HtmlCommentItem[]) {
  const [editing, setEditing] = useState(() => new Map<string, HtmlCommentItem>())
  const trackEdit = useCallback((comment: HtmlCommentItem, started: boolean) => {
    setEditing((current) => {
      const next = new Map(current)
      if (started) {
        next.set(comment.id, comment)
      } else {
        next.delete(comment.id)
      }
      return next
    })
  }, [])
  const removed = useMemo(() => {
    const items = new Map(editing)
    for (const item of comments) {
      items.delete(item.id)
    }
    return items
  }, [comments, editing])
  return { editing, removed, trackEdit }
}

export const HtmlCommentCard = memo(function HtmlCommentCard({
  comment,
  active,
  state,
  jump,
  failed,
  shared,
  editDeleted,
  trackEdit,
  reveal,
  changePosition,
  onDelete,
  onEdit
}: HtmlCommentActions & {
  comment: HtmlCommentItem
  active: boolean
  state?: HtmlPlacement['state']
  jump: boolean
  failed: boolean
  shared: boolean
  editDeleted: boolean
  trackEdit: (comment: HtmlCommentItem, active: boolean) => void
  reveal: (id: string) => void
  changePosition?: (comment: HtmlCommentItem) => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = usePositionLabel(state)
  const quote = useHtmlExcerpt(comment)
  const { id } = comment
  const version = comment.updatedAt ?? comment.createdAt
  const editBase = useRef(comment)
  const change = async (operation: () => Promise<boolean>): Promise<boolean> => {
    try {
      return await operation()
    } catch {
      if (!shared) {
        toast.error(t('auto.components.editor.diffCommentSaveFailed', 'Failed to save comment'))
      }
      return false
    }
  }
  return (
    <div
      data-html-comment={id}
      data-html-position={id}
      data-html-state={state}
      tabIndex={jump ? 0 : undefined}
      className={`shrink-0 rounded-lg ${jump ? 'cursor-pointer' : ''} ${active ? 'ring-1 ring-ring' : ''}`}
      onClickCapture={(event) => {
        // The version belongs to the text the reader started editing, even after a refresh.
        if (
          event.target instanceof Element &&
          event.target.closest('button') &&
          !event.currentTarget.querySelector('textarea')
        ) {
          editBase.current = comment
        }
      }}
      onClick={(event) => {
        if (
          jump &&
          event.target instanceof Element &&
          !event.target.closest('button,a,textarea,input')
        ) {
          reveal(id)
        }
      }}
      onKeyDown={(event) => {
        if (jump && event.target === event.currentTarget && event.key === 'Enter') {
          reveal(id)
        }
      }}
    >
      <DiffCommentCard
        lineNumber={comment.endLine}
        label={null}
        author={formatCommentTime(version)}
        sentAt={comment.sentAt}
        quote={formatMarkdownReviewCardQuote(quote)}
        body={comment.body}
        editRevision={comment.privateRevision}
        editDeleted={editDeleted}
        onEditingChange={(editing) => trackEdit(comment, editing)}
        onDelete={editDeleted ? undefined : () => void change(() => onDelete(comment))}
        onSubmitEdit={(body) => change(() => onEdit(editBase.current, body))}
      />
      {comment.anchorContext?.html?.original?.quote && (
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
          <p className="break-words">{comment.anchorContext.html.original.quote}</p>
        </details>
      )}
      {label || failed ? (
        <div className="px-2 py-1 text-xs text-muted-foreground" role="status">
          {label}
          {failed ? (
            <span className="block">
              {t(
                'auto.components.selfHostedArtifacts.shareViewer.htmlNotVisible',
                'Could not show the position.'
              )}
            </span>
          ) : jump && state !== 'exact' ? (
            <span className="ml-1 underline">
              {t('auto.components.selfHostedArtifacts.shareViewer.htmlNearby', 'Show nearby')}
            </span>
          ) : null}
        </div>
      ) : null}
      {changePosition && (label || active) && (
        <Button size="sm" variant="ghost" onClick={() => changePosition(comment)}>
          {t('auto.components.selfHostedArtifacts.shareViewer.reselect', 'Change position')}
        </Button>
      )}
    </div>
  )
})
