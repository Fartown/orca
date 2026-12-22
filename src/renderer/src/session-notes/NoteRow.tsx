import { useState } from 'react'
import { Copy, Link2, Pencil, Plus, TextAlignStart, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton } from '@/components/right-sidebar/source-control/listing/action-button'
import { Button } from '@/components/ui/button'
import { useFieldError } from '@/components/ui/field-error'
import { Textarea } from '@/components/ui/textarea'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { useNowSnapshot } from '@/lib/window-activity/use-now'
import { copyClipboardText } from '@/lib/clipboard/copy-clipboard-text'
import { SESSION_NOTE_MAX_LENGTH, type SessionNote } from '../../../shared/session-notes/contract'
import { extractTerminalHttpLinks } from '../../../shared/terminal/links/terminal-http-url-extraction'
import { runNotes, type NoteSession } from './session'

const dateFormat: Intl.DateTimeFormatOptions = {
  month: 'numeric',
  day: 'numeric'
}
const timeFormat: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit'
}

const calendarDay = (ms: number) => new Date(ms).toDateString()

type NoteProps = { session: NoteSession; note: SessionNote }

export function NoteForm({
  session,
  note,
  onCancel
}: {
  session: NoteSession
  note?: SessionNote
  onCancel?: () => void
}) {
  const t = useTranslate()
  const [original] = useState(note?.text)
  const [text, setText] = useState(original ?? '')
  const changed = original !== note?.text
  const [busy, setBusy] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const value = text.trim()
  const error = useFieldError(
    (changed &&
      t(
        'sessionNotes.changed',
        'This note changed. Copy your draft and cancel to see the latest text.'
      )) ||
      (attempted && !value) ||
      (value.length > SESSION_NOTE_MAX_LENGTH &&
        t('sessionNotes.tooLong', 'Notes can contain up to {{limit}} characters.', {
          limit: SESSION_NOTE_MAX_LENGTH
        }))
  )

  async function save() {
    setAttempted(true)
    if (busy || changed || !value || value.length > SESSION_NOTE_MAX_LENGTH) {
      return
    }
    setBusy(true)
    try {
      const sessionId = session.sessionId
      await runNotes(
        session,
        note
          ? { op: 'update', sessionId, id: note.id, text: value }
          : { op: 'add', sessionId, text: value }
      )
      setText('')
      setAttempted(false)
      onCancel?.()
    } catch {
      toast.error(t('sessionNotes.saveFailed', 'Could not save note.'))
    }
    setBusy(false)
  }
  return (
    <div className="space-y-1.5">
      <div
        className={
          note
            ? 'flex'
            : 'flex items-end rounded-md border border-input focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/50 has-aria-invalid:border-destructive dark:bg-input/30'
        }
      >
        <label
          className={
            note ? 'flex flex-1 min-w-0' : 'flex flex-1 min-w-0 cursor-text py-2 pl-3 pr-1'
          }
        >
          <Textarea
            {...error.props}
            variant={note ? 'default' : 'composite'}
            rows={note ? 2 : 1}
            readOnly={busy}
            className={
              note
                ? 'field-sizing-content max-h-32 min-h-16 resize-none'
                : 'field-sizing-content min-h-5 max-h-28 flex-1'
            }
            aria-label={
              note ? t('sessionNotes.edit', 'Edit note') : t('sessionNotes.add', 'Add note')
            }
            placeholder={t('sessionNotes.placeholder', 'Write a note or paste a link…')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void save()
              } else if (event.key === 'Escape' && onCancel && !busy) {
                event.stopPropagation()
                onCancel()
              }
            }}
          />
        </label>
        {!note && (
          <div className="mr-1.5 mb-1.5 flex">
            <ActionButton
              icon={Plus}
              title={t('sessionNotes.add', 'Add note')}
              disabled={busy || !value || value.length > SESSION_NOTE_MAX_LENGTH}
              onClick={() => void save()}
            />
          </div>
        )}
      </div>
      {error.hint}
      {note && (
        <div className="flex justify-end gap-1">
          <Button size="xs" variant="ghost" disabled={busy} onClick={onCancel}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            size="xs"
            disabled={busy || changed || !value || value.length > SESSION_NOTE_MAX_LENGTH}
            onClick={() => void save()}
          >
            {t('common.save', 'Save')}
          </Button>
        </div>
      )}
    </div>
  )
}

function NoteText({ text }: { text: string }) {
  const links = extractTerminalHttpLinks(text)
  const link = links.length === 1 ? links[0] : null
  const label = link ? text.slice(0, link.startIndex).trim() : ''
  if (link && link.endIndex === text.length && !label.includes('\n')) {
    return (
      <p className="min-w-0 flex-1">
        <a
          href={link.url}
          title={link.url}
          className="group/link flex select-text gap-2 rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(event) => openAppHttpLinkFromAnchor(event)}
        >
          <Link2 aria-hidden className="mt-0.5 size-4 shrink-0 text-theme-accent" />
          <span className="min-w-0">
            {label && (
              <span className="block font-medium whitespace-pre-wrap wrap-anywhere group-hover/link:underline underline-offset-2">
                {label}{' '}
              </span>
            )}
            <span
              className={
                label
                  ? 'block truncate text-xs text-muted-foreground group-hover/link:text-foreground'
                  : 'block truncate text-theme-accent group-hover/link:underline underline-offset-2'
              }
            >
              {text.slice(link.startIndex)}
            </span>
          </span>
        </a>
      </p>
    )
  }
  const parts: React.ReactNode[] = []
  let offset = 0
  for (const { url, startIndex, endIndex } of links) {
    parts.push(
      text.slice(offset, startIndex),
      <a
        key={startIndex}
        href={url}
        className="text-theme-accent underline-offset-2 hover:underline"
        onClick={(event) => openAppHttpLinkFromAnchor(event)}
      >
        {text.slice(startIndex, endIndex)}
      </a>
    )
    offset = endIndex
  }
  return (
    <div className="flex min-w-0 flex-1 gap-2">
      <TextAlignStart aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 select-text whitespace-pre-wrap wrap-anywhere">
        {parts}
        {text.slice(offset)}
      </p>
    </div>
  )
}

export function NoteRow({ session, note }: NoteProps) {
  const t = useTranslate()
  const today = useNowSnapshot(60_000, calendarDay)
  const [mode, setMode] = useState<'read' | 'edit' | 'confirm' | 'deleting'>('read')
  const cancel = () => setMode('read')
  async function remove() {
    setMode('deleting')
    try {
      await runNotes(session, { op: 'delete', sessionId: session.sessionId, id: note.id })
    } catch {
      toast.error(t('sessionNotes.deleteFailed', 'Could not delete note.'))
      cancel()
    }
  }
  return (
    <li className="group/note rounded-md px-2.5 py-2.5 text-[13px] leading-5 hover:bg-accent focus-within:bg-accent">
      {mode === 'edit' ? (
        <NoteForm session={session} note={note} onCancel={cancel} />
      ) : (
        <div className="flex items-start gap-2">
          <NoteText text={note.text} />
          {mode === 'read' ? (
            <div className="relative -mr-1 flex h-5 shrink-0 items-center justify-end">
              <span className="absolute right-1 text-2xs whitespace-nowrap text-muted-foreground tabular-nums group-hover/note:invisible group-focus-within/note:invisible pointer-coarse:invisible">
                {uiDateTimeFormat(
                  calendarDay(note.createdAt) === today ? timeFormat : dateFormat
                ).format(note.createdAt)}
              </span>
              <div className="flex opacity-0 group-hover/note:opacity-100 group-focus-within/note:opacity-100 pointer-coarse:opacity-100">
                <ActionButton
                  icon={Copy}
                  title={t('common.copy', 'Copy')}
                  onClick={() =>
                    void copyClipboardText({
                      text: note.text,
                      successMessage: t('sessionNotes.copied', 'Note copied'),
                      failureMessage: t('sessionNotes.copyFailed', 'Could not copy note.')
                    })
                  }
                />
                <ActionButton
                  icon={Pencil}
                  title={t('sessionNotes.edit', 'Edit note')}
                  onClick={() => setMode('edit')}
                />
                <ActionButton
                  icon={Trash2}
                  title={t('common.delete', 'Delete')}
                  onClick={() => setMode('confirm')}
                />
              </div>
            </div>
          ) : (
            <div className="flex shrink-0 gap-1">
              <Button size="xs" variant="ghost" disabled={mode === 'deleting'} onClick={cancel}>
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                size="xs"
                variant="destructive"
                disabled={mode === 'deleting'}
                onClick={() => void remove()}
              >
                {t('common.delete', 'Delete')}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  )
}
