import { ChevronDown, ChevronUp, CircleCheck, Copy, Download, X } from 'lucide-react'
import { CommentIcon } from '@/components/markdown-reader/notes/CommentIcon'
import { toast } from 'sonner'
import type { NoteGroup } from '@/components/markdown-reader/notes/notes-in-order'
import { useTranslate } from '@/i18n/use-translate'
import type { ArtifactShareComment } from '../../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import type { ShareCommentPlacements } from '../ShareCommentPlacements'
import { useShareComments } from '../share-viewer-comments-state'
import { usePositionLabels } from '../use-position-label'
import { copyShareText } from './copy-share-text'
import { lostReason, type ShareCommentGroups } from './share-comment-groups'
import { downloadText, shareCommentsText } from './share-comment-export'
import { ShareCommentItem } from './ShareCommentItem'
import { ShareMenu } from './ShareMenu'
import { useDragToClose } from './use-drag-to-close'

const TABS = ['open', 'resolved', 'outdated'] as const

export function useShareGroupNames(): Record<NoteGroup, string> {
  const t = useTranslate()
  return {
    open: t('markdownReader.notes.groupOpen', 'Open'),
    resolved: t('markdownReader.notes.groupResolved', 'Resolved'),
    outdated: t('markdownReader.notes.groupOutdated', 'Outdated')
  }
}

function Nothing({ title, hint }: { title: string; hint?: string }): React.JSX.Element {
  return (
    <div className="share-comments-none">
      <CommentIcon aria-hidden />
      <strong>{title}</strong>
      {hint ? <span>{hint}</span> : null}
    </div>
  )
}

/** The comments on the document, beside it or, on a phone, in a sheet from below. */
export function ShareCommentPanel({
  title,
  groups,
  placements,
  tab,
  currentId,
  isPhone,
  onTab,
  onSelect,
  onChoose,
  onMove,
  onClose
}: {
  title: string
  groups: ShareCommentGroups
  placements: ShareCommentPlacements
  tab: NoteGroup
  currentId: string | undefined
  isPhone: boolean
  onTab: (tab: NoteGroup) => void
  onSelect: (comment: ArtifactShareComment) => void
  /** The next one after one that is done with: the text stays where it is. */
  onChoose: (comment: ArtifactShareComment) => void
  onMove: (comment: ArtifactShareComment) => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const names = useShareGroupNames()
  const reasons = usePositionLabels()
  const { hasFailed, reload, changeThread } = useShareComments()
  const drag = useDragToClose(onClose)
  const shown = groups[tab]
  const total = TABS.reduce((sum, one) => sum + groups[one].length, 0)
  const at = shown.findIndex(({ id }) => id === currentId)

  const resolveAll = async (): Promise<void> => {
    const ids = shown.map(({ id }) => id)
    if (await changeThread(ids, { type: 'resolve' })) {
      toast.success(
        t('markdownReader.notes.resolvedAll', '{{count}} comments resolved', {
          count: ids.length,
          defaultValue_one: '{{count}} comment resolved'
        }),
        {
          action: {
            label: t('markdownReader.undo', 'Undo'),
            onClick: () => void changeThread(ids, { type: 'reopen' })
          }
        }
      )
    }
  }
  const copyShown = {
    icon: Copy,
    label: t('markdownReader.notes.copyGroup', 'Copy comments: {{group}}', { group: names[tab] }),
    onSelect: () =>
      void copyShareText(
        shareCommentsText(title, [{ label: names[tab], comments: shown }], t),
        t('markdownReader.page.copiedComments', '{{count}} comments copied', {
          count: shown.length,
          defaultValue_one: '{{count}} comment copied'
        }),
        t
      )
  }
  const menu = [
    ...(tab === 'open' && shown.length > 0
      ? [
          {
            icon: CircleCheck,
            label: t('markdownReader.notes.resolveAll', 'Resolve all open comments'),
            onSelect: () => void resolveAll()
          }
        ]
      : []),
    ...(shown.length > 0 ? [copyShown] : []),
    {
      icon: Download,
      label: t('markdownReader.page.exportComments', 'Export all comments'),
      onSelect: () =>
        downloadText(
          `${title}-${t('markdownReader.notes.title', 'Comments')}.md`,
          shareCommentsText(
            title,
            TABS.map((one) => ({ label: names[one], comments: groups[one] })),
            t
          )
        )
    }
  ]
  return (
    <>
      <header className="share-comments-header" {...(isPhone ? drag : {})}>
        {isPhone ? <span className="share-sheet-handle" aria-hidden /> : null}
        <h2>{t('markdownReader.notes.title', 'Comments')}</h2>
        {shown.length > 1 ? (
          <div className="share-stepper">
            <button
              type="button"
              aria-label={t('markdownReader.notes.previous', 'Previous comment')}
              title={t('markdownReader.notes.previousHint', 'Previous comment (K)')}
              disabled={at <= 0}
              onClick={() => onSelect(shown[at - 1]!)}
            >
              <ChevronUp aria-hidden />
            </button>
            <span>
              {at + 1}/{shown.length}
            </span>
            <button
              type="button"
              aria-label={t('markdownReader.notes.next', 'Next comment')}
              title={t('markdownReader.notes.nextHint', 'Next comment (J)')}
              disabled={at >= shown.length - 1}
              onClick={() => onSelect(shown[at + 1]!)}
            >
              <ChevronDown aria-hidden />
            </button>
          </div>
        ) : null}
        {total > 0 ? (
          <ShareMenu
            label={t('markdownReader.page.moreForComments', 'More for the comments')}
            groups={[menu]}
          />
        ) : null}
        {isPhone ? (
          <button
            type="button"
            className="share-icon-button"
            aria-label={t('markdownReader.notes.close', 'Hide comments')}
            onClick={onClose}
          >
            <X aria-hidden />
          </button>
        ) : null}
      </header>
      {total > 0 ? (
        <div className="share-comments-tabs">
          <div role="tablist" className="share-segmented is-tall">
            {TABS.map((one) => (
              <button
                key={one}
                type="button"
                role="tab"
                aria-selected={tab === one}
                onClick={() => onTab(one)}
              >
                {names[one]}
                {groups[one].length > 0 ? <span>{groups[one].length}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {hasFailed && total === 0 ? (
        <div className="share-comments-none">
          <span>{t('markdownReader.page.commentsFailed', 'The comments did not load')}</span>
          <button type="button" className="share-button is-filled" onClick={reload}>
            {t('markdownReader.page.retry', 'Try again')}
          </button>
        </div>
      ) : total === 0 ? (
        <Nothing
          title={t('markdownReader.notes.none', 'No comments yet')}
          hint={t('markdownReader.notes.noneHint', 'Select some text to write one')}
        />
      ) : shown.length === 0 ? (
        <Nothing
          title={
            tab === 'open'
              ? t('markdownReader.page.noOpen', 'No open comments')
              : tab === 'resolved'
                ? t('markdownReader.page.noResolved', 'No resolved comments')
                : t('markdownReader.page.noOutdated', 'No outdated comments')
          }
        />
      ) : (
        <ul className="share-comment-list">
          {shown.map((comment, index) => {
            const reason = lostReason(placements.get(comment.id))
            return (
              <ShareCommentItem
                key={comment.id}
                comment={comment}
                isCurrent={comment.id === currentId}
                reason={reason && reasons[reason]}
                onSelect={() => onSelect(comment)}
                onMove={() => onMove(comment)}
                onDone={() => {
                  const next = shown[index + 1] ?? shown[index - 1]
                  if (next && comment.id === currentId) {
                    onChoose(next)
                  }
                }}
              />
            )
          })}
        </ul>
      )}
    </>
  )
}
