import { useRef, useState } from 'react'
import {
  Check,
  CircleCheck,
  Copy,
  CornerUpLeft,
  Ellipsis,
  Pencil,
  Send,
  TextCursorInput,
  TextQuote,
  Trash2
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  formatMarkdownReviewNotes,
  type MarkdownReviewNote
} from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { copyMarkdownReviewNotesForAgent } from '@/lib/editor/markdown/review-notes/markdown-review-note-copy'
import { appStoreActions } from '@/store/actions'
import { sameReviewNoteRevision } from '../../../../../shared/file-review/diff-comment-mutation'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { isUnsentNote } from '../../../../../shared/markdown-reader/note-thread'
import { markdownNoteAnchor } from '../../../../../shared/markdown-review-anchor-recovery/markdown-note'
import { useConfirmationDialog } from '../../../lib/confirmation/confirmation-dialog-context'
import { NotesSendMenu } from '../../editor/review-note-delivery/NotesSendMenu'
import { useReviewNoteEdit } from '../../markdown-review-anchor-recovery/MarkdownReviewDrafts'
import { getMarkdownReviewAnchorLabel } from '../../markdown-review-anchor-recovery/review-anchor-position'
import { readShareNote } from '../../../../../shared/markdown-reader/share-note'
import type { NoteThreadSupport } from '../note-threads/use-note-thread-support'
import type { ReaderNotes } from '../reader-session'
import { isLost } from './notes-in-order'
import { NoteTextBox } from './NoteTextBox'
import { Reply } from './Reply'
import { When } from './When'
import { deliverNotes } from './deliver-notes'

/** Replies that are half written, for as long as the window is open: the list is drawn again for every document. */
const replyDrafts = new Map<string, string>()

export function NoteCard({
  note,
  notes,
  isActive,
  support,
  onPick,
  onDone
}: {
  note: MarkdownReviewNote
  notes: ReaderNotes
  isActive: boolean
  support: NoteThreadSupport
  onPick: () => void
  /** It leaves this list: resolved, opened again or deleted. */
  onDone: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const confirm = useConfirmationDialog()
  const { owner, content, linesOf } = notes
  const [edit, setEdit] = useReviewNoteEdit(note)
  const card = useRef<HTMLElement>(null)
  const [reply, setReply] = useState(() => replyDrafts.get(note.id) ?? null)
  const [isReplying, setIsReplying] = useState(false)
  const isOld = support === 'unsupported'
  const shared = readShareNote(note)
  const text = shared?.text ?? note.body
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
  const { resolved, replies = [] } = note
  const state = notes.states.get(note.id)
  const reason = getMarkdownReviewAnchorLabel(isLost(state) || state === 'edited', state)
  const isStale = Boolean(edit?.base && !sameReviewNoteRevision(edit.base, note))
  const original = markdownNoteAnchor(note)?.original?.quote

  const saveEdit = (): void => {
    if (!edit) {
      return
    }
    const body = `${shared?.prefix ?? ''}${edit.text.trim()}`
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

  const finish = async (isDone: Promise<boolean>): Promise<void> => {
    if (await isDone) {
      onDone()
    }
  }
  const remove = async (): Promise<void> => {
    const isSure = await confirm({
      title: t('markdownReader.page.deleteComment', 'Delete the comment'),
      description: t(
        'markdownReader.page.deleteCommentHint',
        'It cannot be brought back. Delete this comment?'
      ),
      confirmLabel: t('markdownReader.page.confirmDelete', 'Delete'),
      confirmVariant: 'destructive'
    })
    if (isSure) {
      await finish(
        appStoreActions.deleteDiffCommentsByIds(owner, [note.id], [note]).catch(() => false)
      )
    }
  }
  const relocate = t('markdownReader.notes.relocate', 'Choose another place')
  const isReplyOpen = reply !== null && isActive

  return (
    <article
      ref={card}
      className={cn('markdown-reader-note', isActive && 'is-active')}
      data-markdown-reader-note={note.id}
      aria-current={isActive || undefined}
      onClick={({ target, currentTarget }) => {
        // A menu is somewhere else, but its presses come up to here too.
        if (
          target instanceof Element &&
          currentTarget.contains(target) &&
          !target.closest('button,textarea')
        ) {
          onPick()
        }
      }}
    >
      {reason ? (
        <div className={cn('markdown-reader-note-reason', !resolved && isLost(state) && 'is-lost')}>
          <span>{reason}</span>
          {resolved ? null : (
            <button type="button" disabled={notes.isMoving} onClick={() => notes.startMove(note)}>
              {relocate}
            </button>
          )}
        </div>
      ) : null}
      {note.selectedText ? (
        <button
          type="button"
          className="markdown-reader-note-quote"
          title={note.selectedText}
          disabled={isLost(state)}
          onClick={onPick}
        >
          <span>{note.selectedText}</span>
        </button>
      ) : null}
      {original && original !== note.selectedText ? (
        <p className="markdown-reader-note-original" title={original}>
          {t('markdownReader.page.firstOn', 'First on: {{text}}', { text: original })}
        </p>
      ) : null}
      {edit ? (
        <NoteTextBox
          value={edit.text}
          placeholder={t('markdownReader.notes.edit', 'Edit')}
          submitLabel={t('markdownReader.notes.save', 'Save')}
          minHeight={66}
          isBusy={edit.submitting}
          canSubmit={!isStale}
          alert={
            isStale && !edit.submitting
              ? t(
                  'markdownReviewAnchorRecovery.editConflict',
                  'The comment changed. Copy your draft before canceling to review the latest version.'
                )
              : undefined
          }
          onChange={(text) => setEdit({ ...edit, text })}
          onSubmit={saveEdit}
          onCancel={() => setEdit(undefined)}
        />
      ) : (
        <p className={cn('markdown-reader-note-body', resolved && 'is-resolved')}>{text}</p>
      )}
      {replies.length > 0 ? (
        <ul className="markdown-reader-replies">
          {replies.map((one) => (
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
        </ul>
      ) : null}
      {resolved?.by ? (
        <p className="markdown-reader-note-line">
          <CircleCheck aria-hidden />
          {t('markdownReader.notes.resolvedBy', 'Resolved by {{name}}', { name: resolved.by })}
          <When at={resolved.at} />
        </p>
      ) : null}
      {note.sentAt ? (
        <p
          className="markdown-reader-note-line"
          title={new Date(note.sentAt).toLocaleString(locale)}
        >
          <Send aria-hidden />
          {note.sentTo
            ? t('markdownReader.notes.sentTo', 'Sent to {{name}}', { name: note.sentTo })
            : t('markdownReader.notes.sent', 'Sent')}
        </p>
      ) : null}
      {isReplyOpen ? (
        <NoteTextBox
          value={reply}
          placeholder={t('markdownReader.page.replyPlaceholder', 'Write a reply…')}
          submitLabel={t('markdownReader.notes.reply', 'Reply')}
          minHeight={22}
          isBusy={isReplying}
          onChange={(text) => {
            replyDrafts.set(note.id, text)
            setReply(text)
          }}
          onSubmit={sendReply}
          onCancel={() => writeReply(null)}
        />
      ) : (
        <div className="markdown-reader-note-footer">
          {resolved && !resolved.by ? (
            <CircleCheck className="markdown-reader-note-done" aria-hidden />
          ) : null}
          <When at={note.createdAt} isEdited={note.updatedAt !== undefined} />
          {isActive ? (
            <>
              {resolved ? null : (
                <button
                  type="button"
                  className="markdown-reader-note-action"
                  disabled={isOld}
                  title={oldHost}
                  onClick={() => setReply('')}
                >
                  <CornerUpLeft aria-hidden />
                  {t('markdownReader.notes.reply', 'Reply')}
                </button>
              )}
              <button
                type="button"
                className={cn('markdown-reader-note-action', !resolved && 'is-main')}
                disabled={isOld}
                title={oldHost}
                onClick={() =>
                  void finish(
                    change(
                      owner,
                      resolved
                        ? { type: 'reopen', ids: [note.id] }
                        : { type: 'resolve', ids: [note.id], resolution: { at: Date.now() } }
                    )
                  )
                }
              >
                {resolved ? null : <Check aria-hidden />}
                {resolved
                  ? t('markdownReader.notes.reopen', 'Reopen')
                  : t('markdownReader.notes.resolve', 'Resolve')}
              </button>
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
                      notes: [note],
                      formatPrompt: (sent) =>
                        formatMarkdownReviewNotes(sent, content, { canReply: !isOld, linesOf })
                    }
                  ]}
                  targetModeLabel={t('auto.components.editor.NotesSendMenu.thisNote', 'This note')}
                  noun="comments"
                  triggerClassName="size-7 rounded-full"
                  onDelivered={(sent, to) => deliverNotes(owner, sent, to)}
                />
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="markdown-reader-icon-button"
                    aria-label={t('markdownReader.page.moreForComment', 'More for this comment')}
                  >
                    <Ellipsis aria-hidden />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  onCloseAutoFocus={(event) => {
                    // What is edited has the keys, not the button of this menu.
                    if (edit) {
                      event.preventDefault()
                      card.current?.querySelector('textarea')?.focus({ preventScroll: true })
                    }
                  }}
                >
                  <DropdownMenuItem
                    onSelect={() => setEdit({ base: note, text, submitting: false })}
                  >
                    <Pencil />
                    {t('markdownReader.notes.edit', 'Edit')}
                  </DropdownMenuItem>
                  {reason && !resolved ? null : (
                    <DropdownMenuItem
                      disabled={notes.isMoving}
                      onSelect={() => notes.startMove(note)}
                    >
                      <TextCursorInput />
                      {relocate}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onSelect={() =>
                      void copyMarkdownReviewNotesForAgent({
                        notes: [note],
                        content,
                        linesOf,
                        writeClipboardText: window.api.ui.writeClipboardText
                      })
                    }
                  >
                    <Copy />
                    {t('markdownReader.notes.copy', 'Copy')}
                  </DropdownMenuItem>
                  {original && original !== note.selectedText ? (
                    <DropdownMenuItem
                      onSelect={() => void window.api.ui.writeClipboardText(original)}
                    >
                      <TextQuote />
                      {t('markdownReader.notes.copyOriginal', 'Copy the text it was written on')}
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
                    <Trash2 />
                    {t('markdownReader.notes.delete', 'Delete')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : null}
        </div>
      )}
    </article>
  )
}
