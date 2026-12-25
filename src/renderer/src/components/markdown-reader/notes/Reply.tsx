import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import type { NoteReply } from '../../../../../shared/markdown-reader/note-thread'
import { NoteTextBox } from './NoteTextBox'

export function When({ at }: { at: number }): React.JSX.Element {
  const locale = useIntlLocale()
  const now = useNow(60_000)
  return (
    <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString(locale)}>
      {formatUiShortTimeAgo(at, locale, Math.max(now, at))}
    </time>
  )
}

export function Reply({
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
        <strong>
          {reply.fromReader
            ? t('markdownReader.notes.reader', 'Reader')
            : (reply.author ?? t('markdownReader.notes.you', 'You'))}
        </strong>
        <When at={reply.createdAt} />
        {isActive && canWrite && text === null && !reply.author ? (
          <span className="ml-auto flex">
            {reply.fromReader ? null : (
              <Button variant="ghost" size="xs" onClick={() => setText(reply.body)}>
                {t('markdownReader.notes.edit', 'Edit')}
              </Button>
            )}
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
