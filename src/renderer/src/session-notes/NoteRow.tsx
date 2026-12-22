import { useState } from 'react'
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton } from '@/components/right-sidebar/source-control/listing/action-button'
import { Button } from '@/components/ui/button'
import { useFieldError } from '@/components/ui/field-error'
import { Textarea } from '@/components/ui/textarea'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { copyClipboardText } from '@/lib/clipboard/copy-clipboard-text'
import { SESSION_NOTE_MAX_LENGTH, type SessionNote } from '../../../shared/session-notes/contract'
import { extractTerminalHttpLinks } from '../../../shared/terminal/links/terminal-http-url-extraction'
import { runNotes, type NoteSession } from './session'

const dateFormat: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
}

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
      <Textarea
        {...error.props}
        rows={2}
        readOnly={busy}
        className="max-h-32 min-h-14 resize-none"
        aria-label={note ? t('sessionNotes.edit', 'Edit note') : t('sessionNotes.add', 'Add note')}
        placeholder={t('sessionNotes.placeholder', 'Paste a link or jot down a detail…')}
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
      {error.hint}
      <div className="flex justify-end gap-1">
        {onCancel && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={onCancel}>
            {t('common.cancel', 'Cancel')}
          </Button>
        )}
        <Button size="xs" disabled={busy || changed || !value} onClick={() => void save()}>
          {note ? (
            t('common.save', 'Save')
          ) : (
            <>
              <Plus />
              {t('sessionNotes.add', 'Add note')}
            </>
          )}
        </Button>
      </div>
    </div>
  )
}

function NoteText({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  let offset = 0
  for (const { url, startIndex, endIndex } of extractTerminalHttpLinks(text)) {
    parts.push(
      text.slice(offset, startIndex),
      <a
        key={startIndex}
        href={url}
        className="underline underline-offset-2"
        onClick={(event) => openAppHttpLinkFromAnchor(event)}
      >
        {text.slice(startIndex, endIndex)}
      </a>
    )
    offset = endIndex
  }
  return (
    <p className="select-text whitespace-pre-wrap text-sm wrap-anywhere">
      {parts}
      {text.slice(offset)}
    </p>
  )
}

export function NoteRow({ session, note }: NoteProps) {
  const t = useTranslate()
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
    <li className="px-3 py-2">
      {mode === 'edit' ? (
        <NoteForm session={session} note={note} onCancel={cancel} />
      ) : (
        <>
          <NoteText text={note.text} />
          <div className="mt-1 flex min-h-6 items-center justify-end gap-0.5">
            {mode === 'read' ? (
              <>
                <span className="mr-auto text-2xs text-muted-foreground">
                  {uiDateTimeFormat(dateFormat).format(note.createdAt)}
                </span>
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
              </>
            ) : (
              <>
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
              </>
            )}
          </div>
        </>
      )}
    </li>
  )
}
