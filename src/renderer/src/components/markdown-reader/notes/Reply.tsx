import { useState } from 'react'
import { Copy, Ellipsis, Pencil, Trash2 } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { NoteReply } from '../../../../../shared/markdown-reader/note-thread'
import { useConfirmationDialog } from '../../dismiss/confirmation/confirmation-dialog-context'
import { NoteTextBox } from './NoteTextBox'
import { When } from './When'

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
  const confirm = useConfirmationDialog()
  const [text, setText] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  // What an agent answered is not the reader's to change.
  const isTheirs = canWrite && !reply.author
  const remove = async (): Promise<void> => {
    const isSure = await confirm({
      title: t('markdownReader.page.deleteReply', 'Delete the reply'),
      description: t(
        'markdownReader.page.deleteReplyHint',
        'It cannot be brought back. Delete this reply?'
      ),
      confirmLabel: t('markdownReader.page.confirmDelete', 'Delete'),
      confirmVariant: 'destructive'
    })
    if (isSure) {
      onRemove()
    }
  }
  return (
    <li className="markdown-reader-reply">
      {text === null ? (
        <p>{reply.body}</p>
      ) : (
        <NoteTextBox
          value={text}
          placeholder={t('markdownReader.notes.reply', 'Reply')}
          submitLabel={t('markdownReader.notes.save', 'Save')}
          minHeight={22}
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
      <div className="markdown-reader-note-footer">
        {reply.author ? <strong>{reply.author}</strong> : null}
        <When at={reply.createdAt} isEdited={reply.updatedAt !== undefined} />
        {isActive && text === null ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="markdown-reader-icon-button"
                aria-label={t('markdownReader.page.moreForReply', 'More for this reply')}
              >
                <Ellipsis aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {isTheirs && !reply.fromReader ? (
                <DropdownMenuItem onSelect={() => setText(reply.body)}>
                  <Pencil />
                  {t('markdownReader.notes.edit', 'Edit')}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={() => void window.api.ui.writeClipboardText(reply.body)}>
                <Copy />
                {t('markdownReader.notes.copy', 'Copy')}
              </DropdownMenuItem>
              {isTheirs ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
                    <Trash2 />
                    {t('markdownReader.notes.delete', 'Delete')}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </li>
  )
}
