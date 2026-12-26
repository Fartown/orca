import { useEffect, useRef, useState } from 'react'
import {
  Check,
  CircleCheck,
  Copy,
  CornerUpLeft,
  Pencil,
  TextCursorInput,
  Trash2
} from 'lucide-react'
import { readerTime } from '@/components/markdown-reader/relative-time'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import {
  ARTIFACT_SHARE_COMMENT_LIMITS,
  type ArtifactShareComment,
  type ArtifactShareReply
} from '../../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { useShareComments } from '../share-viewer-comments-state'
import { copyShareText } from './copy-share-text'
import { ShareCommentForm } from './ShareCommentForm'
import { ShareConfirm } from './ShareConfirm'
import { ShareMenu } from './ShareMenu'
import { shareCommentText } from './share-comment-export'

function newReplyId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
}

function Written({
  message: { createdAt, updatedAt }
}: {
  message: Pick<ArtifactShareReply, 'createdAt' | 'updatedAt'>
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const now = useNow(60_000)
  const at = Date.parse(createdAt)
  return (
    <span className="share-comment-time">
      <time dateTime={createdAt} title={new Date(at).toLocaleString(locale)}>
        {readerTime(at, now, locale, t)}
      </time>
      {updatedAt ? ` · ${t('markdownReader.page.edited', 'edited')}` : null}
    </span>
  )
}

function Reply({
  comment,
  reply,
  isCurrent
}: {
  comment: ArtifactShareComment
  reply: ArtifactShareReply
  isCurrent: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { changeThread } = useShareComments()
  const [isEditing, setIsEditing] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  return (
    <li>
      {isEditing ? (
        <div className="share-comment-box">
          <ShareCommentForm
            draftKey={`edit:${reply.id}`}
            room="middle"
            submitLabel={t('markdownReader.notes.save', 'Save')}
            initialBody={reply.body}
            maxLength={ARTIFACT_SHARE_COMMENT_LIMITS.reply}
            onSubmit={async (body) => {
              const isSaved = await changeThread([comment.id], {
                type: 'edit-reply',
                replyId: reply.id,
                body
              })
              setIsEditing(!isSaved)
              return isSaved ? null : false
            }}
            onCancel={() => setIsEditing(false)}
          />
        </div>
      ) : (
        <p>{reply.body}</p>
      )}
      <div className="share-comment-footer">
        <Written message={reply} />
        {isCurrent ? (
          <ShareMenu
            label={t('markdownReader.page.moreForReply', 'More for this reply')}
            groups={[
              [
                ...(reply.fromReader
                  ? [
                      {
                        icon: Pencil,
                        label: t('markdownReader.notes.edit', 'Edit'),
                        onSelect: () => setIsEditing(true)
                      }
                    ]
                  : []),
                {
                  icon: Copy,
                  label: t('markdownReader.notes.copy', 'Copy'),
                  onSelect: () =>
                    void copyShareText(
                      reply.body,
                      t('markdownReader.page.copiedReply', 'Reply copied'),
                      t
                    )
                }
              ],
              reply.fromReader
                ? [
                    {
                      icon: Trash2,
                      label: t('markdownReader.notes.delete', 'Delete'),
                      isDanger: true,
                      onSelect: () => setIsDeleting(true)
                    }
                  ]
                : []
            ]}
          />
        ) : null}
      </div>
      {isDeleting ? (
        <ShareConfirm
          title={t('markdownReader.page.deleteReply', 'Delete the reply')}
          description={t(
            'markdownReader.page.deleteReplyHint',
            'It cannot be brought back. Delete this reply?'
          )}
          onConfirm={() =>
            void changeThread([comment.id], { type: 'remove-reply', replyId: reply.id })
          }
          onClose={() => setIsDeleting(false)}
        />
      ) : null}
    </li>
  )
}

/** One comment in the list. Only the one that is chosen shows what can be done with it. */
export function ShareCommentItem({
  comment,
  isCurrent,
  reason,
  onSelect,
  onMove,
  onDone
}: {
  comment: ArtifactShareComment
  isCurrent: boolean
  /** Why its text cannot be shown. */
  reason: string | null
  onSelect: () => void
  onMove: () => void
  /** It leaves this list: resolved, opened again or deleted. */
  onDone: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { changeThread, editComment, deleteComment } = useShareComments()
  const { id, quote, body, replies = [], resolvedAt } = comment
  const isResolved = resolvedAt !== undefined
  const version = comment.updatedAt ?? comment.createdAt
  const original = comment.anchorContext?.markdown?.original?.quote
  const isLost = reason !== null && !isResolved
  const [mode, setMode] = useState<'read' | 'edit' | 'reply'>('read')
  const [isDeleting, setIsDeleting] = useState(false)
  // Sending the same reply again, after an answer that did not come, does not add it twice.
  const [reply, setReply] = useState({ id: newReplyId(), body: '' })
  const card = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (isCurrent) {
      card.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [isCurrent])
  const relocate = t('markdownReader.notes.relocate', 'Choose another place')
  return (
    <li
      ref={card}
      className="share-comment"
      aria-current={isCurrent || undefined}
      onClick={({ target, currentTarget }) => {
        // A dialog is somewhere else, but its presses come up to here too.
        if (
          target instanceof Element &&
          currentTarget.contains(target) &&
          !target.closest('button, textarea, input, [popover]')
        ) {
          onSelect()
        }
      }}
    >
      {reason ? (
        <div className={isLost ? 'share-comment-reason is-lost' : 'share-comment-reason'}>
          <span>{reason}</span>
          {isLost ? (
            <button type="button" onClick={onMove}>
              {relocate}
            </button>
          ) : null}
        </div>
      ) : null}
      {quote ? (
        <button
          type="button"
          className="share-comment-quote"
          title={quote}
          disabled={isLost}
          onClick={onSelect}
        >
          <span>{quote}</span>
        </button>
      ) : null}
      {original && original !== quote ? (
        <p className="share-comment-original" title={original}>
          {t('markdownReader.page.firstOn', 'First on: {{text}}', { text: original })}
        </p>
      ) : null}
      {mode === 'edit' ? (
        <div className="share-comment-box">
          <ShareCommentForm
            draftKey={`edit:${id}`}
            room="middle"
            submitLabel={t('markdownReader.notes.save', 'Save')}
            initialBody={body}
            maxLength={ARTIFACT_SHARE_COMMENT_LIMITS.body}
            onSubmit={async (next) => {
              const isSaved = await editComment(id, next, version)
              setMode(isSaved ? 'read' : 'edit')
              return isSaved ? null : false
            }}
            onCancel={() => setMode('read')}
          />
        </div>
      ) : (
        <p className={isResolved ? 'share-comment-body is-resolved' : 'share-comment-body'}>
          {body}
        </p>
      )}
      {replies.length > 0 ? (
        <ul className="share-comment-replies">
          {replies.map((one) => (
            <Reply key={one.id} comment={comment} reply={one} isCurrent={isCurrent} />
          ))}
        </ul>
      ) : null}
      {mode === 'reply' ? (
        <div className="share-comment-box">
          <ShareCommentForm
            draftKey={`reply:${id}`}
            submitLabel={t('markdownReader.notes.reply', 'Reply')}
            placeholder={t('markdownReader.page.replyPlaceholder', 'Write a reply…')}
            maxLength={ARTIFACT_SHARE_COMMENT_LIMITS.reply}
            onSubmit={async (next) => {
              const replyId = reply.body === next || reply.body === '' ? reply.id : newReplyId()
              setReply({ id: replyId, body: next })
              const isSaved = await changeThread([id], { type: 'reply', replyId, body: next })
              if (isSaved) {
                setReply({ id: newReplyId(), body: '' })
                setMode('read')
              }
              return isSaved ? null : false
            }}
            onCancel={() => setMode('read')}
          />
        </div>
      ) : (
        <div className="share-comment-footer">
          {isResolved ? <CircleCheck className="share-comment-resolved" aria-hidden /> : null}
          <Written message={comment} />
          {isCurrent ? (
            <>
              {isResolved ? null : (
                <button
                  type="button"
                  className="share-comment-action"
                  onClick={() => setMode('reply')}
                >
                  <CornerUpLeft aria-hidden />
                  {t('markdownReader.notes.reply', 'Reply')}
                </button>
              )}
              <button
                type="button"
                className={isResolved ? 'share-comment-action' : 'share-comment-action is-main'}
                onClick={() =>
                  void changeThread([id], { type: isResolved ? 'reopen' : 'resolve' }).then(
                    (isSaved) => isSaved && onDone()
                  )
                }
              >
                {isResolved ? null : <Check aria-hidden />}
                {isResolved
                  ? t('markdownReader.notes.reopen', 'Reopen')
                  : t('markdownReader.notes.resolve', 'Resolve')}
              </button>
              <ShareMenu
                label={t('markdownReader.page.moreForComment', 'More for this comment')}
                groups={[
                  [
                    {
                      icon: Pencil,
                      label: t('markdownReader.notes.edit', 'Edit'),
                      onSelect: () => setMode('edit')
                    },
                    ...(isLost
                      ? []
                      : [{ icon: TextCursorInput, label: relocate, onSelect: onMove }]),
                    {
                      icon: Copy,
                      label: t('markdownReader.notes.copy', 'Copy'),
                      onSelect: () =>
                        void copyShareText(
                          shareCommentText(comment, t),
                          t('markdownReader.page.copiedComment', 'Comment copied'),
                          t
                        )
                    }
                  ],
                  [
                    {
                      icon: Trash2,
                      label: t('markdownReader.notes.delete', 'Delete'),
                      isDanger: true,
                      onSelect: () => setIsDeleting(true)
                    }
                  ]
                ]}
              />
            </>
          ) : null}
        </div>
      )}
      {isDeleting ? (
        <ShareConfirm
          title={t('markdownReader.page.deleteComment', 'Delete the comment')}
          description={t(
            'markdownReader.page.deleteCommentHint',
            'It cannot be brought back. Delete this comment?'
          )}
          onConfirm={() =>
            void deleteComment(id, version).then((isDeleted) => isDeleted && onDone())
          }
          onClose={() => setIsDeleting(false)}
        />
      ) : null}
    </li>
  )
}
