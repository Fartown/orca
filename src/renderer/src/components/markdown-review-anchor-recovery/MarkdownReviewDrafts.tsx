import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useActiveEditorTransientDraft } from '@/components/diff-comments/active-diff-comment-drafts'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import {
  diffCommentOwnerKey,
  type DiffCommentOwner
} from '@/store/slices/diff-comments/diff-comment-owner'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'

type Draft = { base?: DiffComment; text: string; submitting: boolean }
type Session = {
  scope: string
  drafts: ReadonlyMap<string, Draft>
  update: (key: string, draft?: Draft) => void
}
const Drafts = createContext<Session | null>(null)

// A note can move to another block or leave the rail while its edit is open.
export function MarkdownReviewDrafts({
  owner,
  filePath,
  children
}: {
  owner: DiffCommentOwner | null
  filePath: string
  children: ReactNode
}) {
  const [drafts, setDrafts] = useState(new Map<string, Draft>())
  const scope = `${JSON.stringify([owner && diffCommentOwnerKey(owner), filePath])}:`
  const value = useMemo<Session>(
    () => ({
      scope,
      drafts,
      update(key, draft) {
        setDrafts((prior) => {
          const next = new Map(prior)
          if (draft) {
            next.set(key, draft)
          } else {
            next.delete(key)
          }
          return next
        })
      }
    }),
    [scope, drafts]
  )
  return <Drafts value={value}>{children}</Drafts>
}

export function useReviewNoteEdit(note?: DiffComment) {
  const session = useContext(Drafts)
  const [local, setLocal] = useState<Draft>()
  if (!note || !session) {
    return [local, setLocal] as const
  }
  const key = session.scope + note.id
  return [session.drafts.get(key), (draft?: Draft) => session.update(key, draft)] as const
}

export function DeletedMarkdownDrafts({ notes }: { notes: readonly DiffComment[] }) {
  const session = useContext(Drafts)
  const t = useTranslate()
  const root = useRef<HTMLElement>(null)
  const missing = session
    ? [...session.drafts].filter(
        ([key, draft]) =>
          key.startsWith(session.scope) && !notes.some((note) => note.id === draft.base?.id)
      )
    : []
  useActiveEditorTransientDraft(missing.length > 0, root)
  if (!session || !missing.length) {
    return null
  }
  const message = t(
    'markdownReviewAnchorRecovery.editDeleted',
    'This comment was deleted. Copy your draft before canceling.'
  )
  return (
    <aside
      ref={root}
      data-orca-export-hide="true"
      className="absolute right-4 top-12 z-40 flex max-h-[70%] w-64 max-w-full flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-popover p-3 text-xs text-popover-foreground shadow-floating scrollbar-editor"
    >
      {missing.map(([key, draft]) => (
        <div key={key} data-markdown-deleted-draft={draft.base?.id} className="flex flex-col gap-2">
          <div className="text-destructive" role="alert">
            {message}
          </div>
          <Textarea readOnly aria-label={message} value={draft.text} />
          <Button
            variant="ghost"
            size="sm"
            className="self-end"
            disabled={draft.submitting}
            onClick={() => session.update(key)}
          >
            {t('common.cancel', 'Cancel')}
          </Button>
        </div>
      ))}
    </aside>
  )
}
