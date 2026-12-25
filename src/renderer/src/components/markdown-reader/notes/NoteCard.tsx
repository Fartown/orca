import { useState } from 'react'
import { Check, Ellipsis, RotateCcw, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/class-names'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import {
  formatMarkdownReviewNotes,
  type MarkdownReviewNote
} from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { copyMarkdownReviewNotesForAgent } from '@/lib/editor/markdown/review-notes/markdown-review-note-copy'
import { appStoreActions } from '@/store/actions'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import { sameReviewNoteRevision } from '../../../../../shared/file-review/diff-comment-mutation'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { isUnsentNote, type NoteReply } from '../../../../../shared/markdown-reader/note-thread'
import { markdownNoteAnchor } from '../../../../../shared/markdown-review-anchor-recovery/markdown-note'
import { NotesSendMenu } from '../../editor/review-note-delivery/NotesSendMenu'
import { useReviewNoteEdit } from '../../markdown-review-anchor-recovery/MarkdownReviewDrafts'
import { getMarkdownReviewAnchorLabel } from '../../markdown-review-anchor-recovery/review-anchor-position'
import type { NoteThreadSupport } from '../note-threads/use-note-thread-support'
import type { ReaderNotes } from '../reader-session'
import type { NoteGroup } from './notes-in-order'
import { NoteTextBox } from './NoteTextBox'
import { deliverNotes } from './deliver-notes'

/** Replies that are half written, for as long as the window is open: the list is drawn again for every document. */
const replyDrafts = new Map<string, string>()

function When({ at }: { at: number }): React.JSX.Element {
  const locale = useIntlLocale()
  const now = useNow(60_000)
  return (
    <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString(locale)}>
      {formatUiShortTimeAgo(at, locale, Math.max(now, at))}
    </time>
  )
}

function Reply({
  reply,
  isActive,
  canWrite,
  onSave,
  onRemove
}: {
  reply: NoteReply
  isActive: boolean
  canWrite: boolean
  onSave: (body: string) => Promise<boolean>
  onRemove: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [text, setText] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  return (
    <div className="markdown-reader-reply">
      <div className="markdown-reader-note-meta">
        <strong>{reply.author ?? t('markdownReader.notes.you', 'You')}</strong>
        <When at={reply.createdAt} />
        {isActive && canWrite && text === null && !reply.author ? (
          <span className="ml-auto flex">
            <Button variant="ghost" size="xs" onClick={() => setText(reply.body)}>
              {t('markdownReader.notes.edit', 'Edit')}
            </Button>
            <Button variant="ghost" size="xs" onClick={onRemove}>
              {t('markdownReader.notes.delete', 'Delete')}
            </Button>
          </span>
        ) : null}
      </div>
      {text === null ? (
        <p className="markdown-reader-note-body">{reply.body}</p>
      ) : (
        <NoteTextBox
          value={text}
          placeholder={t('markdownReader.notes.reply', 'Reply')}
          submitLabel={t('markdownReader.notes.save', 'Save')}
          isBusy={isBusy}
          onChange={setText}
          onCancel={() => setText(null)}
          onSubmit={() => {
            setIsBusy(true)
            void onSave(text.trim()).then((isSaved) => {
              setIsBusy(false)
              if (isSaved) {
                setText(null)
              }
            })
          }}
        />
      )}
    </div>
  )
}

export function NoteCard({
  note,
  notes,
  group,
  isActive,
  support,
  onPick
}: {
  note: DiffComment
  notes: ReaderNotes
  group: NoteGroup
  isActive: boolean
  support: NoteThreadSupport
  onPick: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { owner, content } = notes
  const [edit, setEdit] = useReviewNoteEdit(note)
  const [reply, setReply] = useState(() => replyDrafts.get(note.id) ?? null)
  const [isReplying, setIsReplying] = useState(false)
  const isOld = support === 'unsupported'
  const oldHost = isOld
    ? t('markdownReader.notes.oldHost', 'Available once Orca on this host is updated')
    : undefined
  const writeReply = (text: string | null): void => {
    if (text) {
      replyDrafts.set(note.id, text)
    } else {
      replyDrafts.delete(note.id)
    }
    setReply(text)
  }
  const change = appStoreActions.changeNoteThread
  const lost = getMarkdownReviewAnchorLabel(group === 'outdated', notes.states.get(note.id))
  const isStale = Boolean(edit?.base && !sameReviewNoteRevision(edit.base, note))
  const original = markdownNoteAnchor(note)?.original?.quote

  const saveEdit = (): void => {
    if (!edit) {
      return
    }
    const body = edit.text.trim()
    if (body === note.body) {
      setEdit(undefined)
      return
    }
    setEdit({ ...edit, submitting: true })
    void appStoreActions
      .updateDiffComment(owner, note.id, body, undefined, note)
      .catch(() => false)
      .then((isSaved) => setEdit(isSaved ? undefined : { ...edit, submitting: false }))
  }
  const sendReply = (): void => {
    if (!reply) {
      return
    }
    setIsReplying(true)
    void change(owner, {
      type: 'reply',
      id: note.id,
      reply: { id: createNonSecureContextUuid(), body: reply.trim(), createdAt: Date.now() }
    }).then((isSaved) => {
      setIsReplying(false)
      if (isSaved) {
        writeReply(null)
      }
    })
  }

  return (
    <article
      className={cn('markdown-reader-note', isActive && 'is-active')}
      data-markdown-reader-note={note.id}
      aria-current={isActive || undefined}
      onClick={(event) => {
        if (!(event.target instanceof Element) || !event.target.closest('button,textarea')) {
          onPick()
        }
      }}
    >
      <div className="markdown-reader-note-meta">
        <strong>{t('markdownReader.notes.you', 'You')}</strong>
        <When at={note.createdAt} />
        {note.sentAt ? (
          <span
            className="markdown-reader-sent"
            title={new Date(note.sentAt).toLocaleString(locale)}
          >
            <Send className="size-3" aria-hidden />
            {note.sentTo
              ? t('markdownReader.notes.sentTo', 'Sent to {{name}}', { name: note.sentTo })
              : t('markdownReader.notes.sent', 'Sent')}
          </span>
        ) : null}
      </div>
      {note.selectedText ? (
        <button type="button" className="markdown-reader-note-quote" onClick={onPick}>
          {note.selectedText}
        </button>
      ) : null}
      {lost ? <p className="markdown-reader-note-lost">{lost}</p> : null}
      {edit ? (
        <NoteTextBox
          value={edit.text}
          placeholder={t('markdownReader.notes.edit', 'Edit')}
          submitLabel={t('markdownReader.notes.save', 'Save')}
          isBusy={edit.submitting}
          canSubmit={!isStale}
          alert={
            isStale && !edit.submitting
              ? t(
                  'markdownReviewAnchorRecovery.editConflict',
                  'The note changed. Copy your draft before canceling to review the latest version.'
                )
              : undefined
          }
          onChange={(text) => setEdit({ ...edit, text })}
          onSubmit={saveEdit}
          onCancel={() => setEdit(undefined)}
        />
      ) : (
        <p className="markdown-reader-note-body">{note.body}</p>
      )}
      {note.replies?.map((one) => (
        <Reply
          key={one.id}
          reply={one}
          isActive={isActive}
          canWrite={!isOld}
          onSave={(body) =>
            change(owner, {
              type: 'edit-reply',
              id: note.id,
              replyId: one.id,
              body,
              at: Date.now()
            })
          }
          onRemove={() =>
            void change(owner, { type: 'remove-reply', id: note.id, replyId: one.id })
          }
        />
      ))}
      {note.resolved ? (
        <p className="markdown-reader-note-resolved">
          <Check className="size-3" aria-hidden />
          {note.resolved.by
            ? t('markdownReader.notes.resolvedBy', 'Resolved by {{name}}', {
                name: note.resolved.by
              })
            : t('markdownReader.notes.resolvedByYou', 'Resolved')}
          <When at={note.resolved.at} />
        </p>
      ) : null}
      {reply !== null && isActive ? (
        <NoteTextBox
          value={reply}
          placeholder={t('markdownReader.notes.reply', 'Reply')}
          submitLabel={t('markdownReader.notes.reply', 'Reply')}
          isBusy={isReplying}
          onChange={(text) => {
            replyDrafts.set(note.id, text)
            setReply(text)
          }}
          onSubmit={sendReply}
          onCancel={() => writeReply(null)}
        />
      ) : null}
      {isActive && !edit && reply === null ? (
        <div className="markdown-reader-note-actions">
          {group === 'outdated' ? (
            <Button
              variant="outline"
              size="xs"
              disabled={notes.isMoving}
              onClick={() => notes.startMove(note)}
            >
              {t('markdownReader.notes.relocate', 'Choose its text again')}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="xs"
            disabled={isOld}
            title={oldHost}
            onClick={() => setReply('')}
          >
            {t('markdownReader.notes.reply', 'Reply')}
          </Button>
          {note.resolved ? (
            <Button
              variant="ghost"
              size="xs"
              disabled={isOld}
              title={oldHost}
              onClick={() => void change(owner, { type: 'reopen', ids: [note.id] })}
            >
              <RotateCcw />
              {t('markdownReader.notes.reopen', 'Reopen')}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              disabled={isOld}
              title={oldHost}
              onClick={() =>
                void change(owner, {
                  type: 'resolve',
                  ids: [note.id],
                  resolution: { at: Date.now() }
                })
              }
            >
              <Check />
              {t('markdownReader.notes.resolve', 'Resolve')}
            </Button>
          )}
          <span className="ml-auto flex items-center">
            {isUnsentNote(note) ? (
              <NotesSendMenu
                owner={owner}
                worktreeId={notes.worktreeId}
                groupId={notes.worktreeId}
                modeIdParts={[
                  'markdown-notes',
                  notes.worktreeId,
                  notes.filePath,
                  'reader',
                  note.id
                ]}
                scopes={[
                  {
                    id: 'note',
                    label: t('auto.components.editor.MarkdownPreview.f37b98999e', 'This note'),
                    notes: [note as MarkdownReviewNote],
                    formatPrompt: (sent) =>
                      formatMarkdownReviewNotes(sent, content, { canReply: !isOld })
                  }
                ]}
                targetModeLabel={t('auto.components.editor.NotesSendMenu.thisNote', 'This note')}
                triggerClassName="size-6"
                onDelivered={(sent, to) => deliverNotes(owner, sent, to)}
              />
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('markdownReader.more', 'More')}
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => setEdit({ base: note, text: note.body, submitting: false })}
                >
                  {t('markdownReader.notes.edit', 'Edit')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() =>
                    void copyMarkdownReviewNotesForAgent({
                      notes: [note as MarkdownReviewNote],
                      content,
                      writeClipboardText: window.api.ui.writeClipboardText
                    })
                  }
                >
                  {t('markdownReader.notes.copy', 'Copy')}
                </DropdownMenuItem>
                {original && original !== note.selectedText ? (
                  <DropdownMenuItem
                    onSelect={() => void window.api.ui.writeClipboardText(original)}
                  >
                    {t('markdownReader.notes.copyOriginal', 'Copy the text it was written on')}
                  </DropdownMenuItem>
                ) : null}
                {group === 'open' ? (
                  <DropdownMenuItem
                    disabled={notes.isMoving}
                    onSelect={() => notes.startMove(note)}
                  >
                    {t('markdownReader.notes.relocate', 'Choose its text again')}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => void appStoreActions.deleteDiffComment(owner, note.id, note)}
                >
                  {t('markdownReader.notes.delete', 'Delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        </div>
      ) : null}
    </article>
  )
}
