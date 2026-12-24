import { memo, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { ShareCommentDraft } from '../share-viewer/share-viewer-comments-state'
import { toast } from 'sonner'
import { DiffCommentCard } from '@/components/diff-comments/DiffCommentCard'
import { useTranslate } from '@/i18n/use-translate'
import { formatMarkdownReviewCardQuote } from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import type { ArtifactShareComment } from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { formatCommentTime } from '../share-viewer/ShareCommentBlock'
import type { HtmlPlacement } from './html-comment-surface'

export type HtmlCommentItem = ArtifactShareComment & { sentAt?: number }
export type HtmlCommentActions = {
  onEdit: (
    id: string,
    body: string,
    version: string,
    position?: ShareCommentDraft
  ) => Promise<boolean>
  onDelete: (id: string, version: string) => Promise<boolean>
}

function usePositionLabel(state?: HtmlPlacement['state']): string | null {
  const t = useTranslate()
  switch (state) {
    case 'changed':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlChanged', 'Original changed')
    case 'deleted':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlDeleted', 'Original deleted')
    case 'hidden':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlHidden', 'Currently hidden')
    case 'ambiguous':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlAmbiguous', 'Uncertain match')
    case 'missing':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlMissing', 'Position not found')
    case 'exact':
      return null
    case undefined:
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlChecking', 'Checking position…')
  }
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

export const HtmlCommentCard = memo(function HtmlCommentCard({
  comment,
  active,
  state,
  jump,
  failed,
  shared,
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
  reveal: (id: string) => void
  changePosition?: (comment: HtmlCommentItem) => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = usePositionLabel(state)
  const quote = useHtmlExcerpt(comment)
  const { id } = comment
  const version = comment.updatedAt ?? comment.createdAt
  const editVersion = useRef(version)
  const change = async (operation: () => Promise<boolean>): Promise<boolean> => {
    const ok = await operation().catch(() => false)
    if (!ok && !shared) {
      toast.error(t('auto.components.editor.diffCommentSaveFailed', 'Failed to save comment'))
    }
    return ok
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
          editVersion.current = version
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
        onDelete={() => void change(() => onDelete(id, version))}
        onSubmitEdit={(body) => change(() => onEdit(id, body, editVersion.current))}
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
