import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, CircleCheck, Copy, Download, Ellipsis, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/class-names'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import { useTranslate } from '@/i18n/use-translate'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import {
  formatMarkdownReviewNotes,
  type MarkdownReviewNote
} from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { copyMarkdownReviewNotesForAgent } from '@/lib/editor/markdown/review-notes/markdown-review-note-copy'
import { downloadFile } from '@/markdown-embed-blocks/board/board-export'
import { appStoreActions } from '@/store/actions'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import { isUnsentNote } from '../../../../../shared/markdown-reader/note-thread'
import { documentTitle } from '../../../../../shared/markdown-reader/title-line'
import { useConfirmationDialog } from '../../dismiss/confirmation/confirmation-dialog-context'
import { NotesSendMenu } from '../../editor/review-note-delivery/NotesSendMenu'
import { SendNotesSlot } from '../../editor/review-note-delivery/SendNotesButton'
import {
  DeletedMarkdownDrafts,
  MarkdownReviewDrafts
} from '../../markdown-review-anchor-recovery/MarkdownReviewDrafts'
import { useNoteThreadSupport } from '../note-threads/use-note-thread-support'
import { useReaderDocument } from '../reader-document'
import { useReaderSession, useReaderSnapshot, type ReaderNotes } from '../reader-session'
import { deliverNotes } from './deliver-notes'
import { commentsText, writtenNotes } from './comments-text'
import { NoteCard } from './NoteCard'
import { noteGroup, notesInOrder, type NoteGroup } from './notes-in-order'
import { CommentIcon } from './CommentIcon'

const GROUPS: readonly NoteGroup[] = ['open', 'resolved', 'outdated']
const WRITING = 'input,textarea,select,[contenteditable="true"]'

function useNoteGroups(notes: ReaderNotes): Record<NoteGroup, MarkdownReviewNote[]> {
  return useMemo(() => {
    const groups: Record<NoteGroup, MarkdownReviewNote[]> = { open: [], resolved: [], outdated: [] }
    for (const note of notesInOrder(notes)) {
      groups[noteGroup(note, notes.states.get(note.id))].push(note)
    }
    return groups
  }, [notes])
}

type Panel = {
  notes: ReaderNotes
  /** On top of the text rather than beside it. */
  isOver: boolean
  /** Closed, and on its way out. */
  isLeaving: boolean
  isSliding: boolean
  areKeysForThis: (target: EventTarget | null) => target is Element
}

export function NotesPanel(panel: Panel): React.JSX.Element {
  const { owner, filePath } = panel.notes
  return (
    <MarkdownReviewDrafts owner={owner} filePath={filePath}>
      <NotesList {...panel} />
    </MarkdownReviewDrafts>
  )
}

function Nothing({ title, hint }: { title: string; hint?: string }): React.JSX.Element {
  return (
    <div className="markdown-reader-notes-none">
      <CommentIcon aria-hidden />
      <strong>{title}</strong>
      {hint ? <span>{hint}</span> : null}
    </div>
  )
}

function NotesList({
  notes,
  isOver,
  isLeaving,
  isSliding,
  areKeysForThis
}: Panel): React.JSX.Element {
  const t = useTranslate()
  const session = useReaderSession()
  const reader = useReaderDocument()
  const activeId = useReaderSnapshot(({ activeNoteId }) => activeNoteId)
  const support = useNoteThreadSupport(notes.owner)
  const groups = useNoteGroups(notes)
  const [chosen, setChosen] = useState<NoteGroup>('open')
  const list = useRef<HTMLDivElement>(null)
  const confirm = useConfirmationDialog()
  const names: Record<NoteGroup, string> = {
    open: t('markdownReader.notes.groupOpen', 'Open'),
    resolved: t('markdownReader.notes.groupResolved', 'Resolved'),
    outdated: t('markdownReader.notes.groupOutdated', 'Outdated')
  }
  const nothing: Record<NoteGroup, string> = {
    open: t('markdownReader.page.noOpen', 'No open comments'),
    resolved: t('markdownReader.page.noResolved', 'No resolved comments'),
    outdated: t('markdownReader.page.noOutdated', 'No outdated comments')
  }

  // Picked in the text, or given its text back: the list follows the note. One that is resolved goes, the list stays.
  const activeGroup = GROUPS.find((group) => groups[group].some(({ id }) => id === activeId))
  const [followed, setFollowed] = useState<string>()
  const follow = activeId && activeGroup ? `${activeId}:${activeGroup}` : undefined
  if (follow !== followed) {
    setFollowed(follow)
    const isFoundAgain = followed === `${activeId}:outdated` && activeGroup === 'open'
    if (activeGroup && (isFoundAgain || !followed?.startsWith(`${activeId}:`))) {
      setChosen(activeGroup)
    }
  }
  const shown = groups[chosen]
  // One of them always is: what is done with the last one goes on with the next.
  const at = Math.max(
    0,
    shown.findIndex(({ id }) => id === activeId)
  )
  const current = shown[at] ?? null
  const currentId = current?.id

  useEffect(() => {
    notes.mark(isLeaving ? null : current)
    return () => notes.mark(null)
  }, [notes, current, isLeaving])
  const listedNoteId = !isLeaving && chosen === 'open' ? (currentId ?? null) : null
  useEffect(() => {
    session?.update({ listedNoteId })
    return () => session?.update({ listedNoteId: null })
  }, [session, listedNoteId])
  useEffect(() => {
    if (currentId) {
      list.current
        ?.querySelector(`[data-markdown-reader-note="${CSS.escape(currentId)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: motionSafeScrollBehavior() })
    }
  }, [currentId])

  const pick = (note: DiffComment): void => {
    session?.update({ activeNoteId: note.id })
    notes.scrollTo(note)
  }
  const onKey = useEffectEvent((event: KeyboardEvent): void => {
    const { key, target, metaKey, ctrlKey, altKey, isComposing } = event
    if (
      (key !== 'j' && key !== 'k') ||
      metaKey ||
      ctrlKey ||
      altKey ||
      isComposing ||
      event.defaultPrevented ||
      !areKeysForThis(target) ||
      target.closest(WRITING)
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const next = shown[at + (key === 'j' ? 1 : -1)]
    if (next) {
      pick(next)
    }
  })
  useEffect(() => {
    if (isLeaving) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => onKey(event)
    addAppKeyListener('keydown', onKeyDown)
    return () => removeAppKeyListener('keydown', onKeyDown)
  }, [isLeaving])
  const { owner, content, worktreeId, filePath, linesOf } = notes
  const unsent = useMemo(() => groups.open.filter(isUnsentNote), [groups])
  const scopes = useMemo(
    () => [
      {
        id: 'all',
        label: t('markdownReader.notes.unsent', 'Comments that were not sent yet'),
        notes: unsent,
        formatPrompt: (sent: readonly MarkdownReviewNote[]) =>
          formatMarkdownReviewNotes(sent, content, { canReply: support !== 'unsupported', linesOf })
      }
    ],
    [t, unsent, content, support, linesOf]
  )
  const resolveAll = async (): Promise<void> => {
    const ids = groups.open.map(({ id }) => id)
    const change = appStoreActions.changeNoteThread
    if (await change(owner, { type: 'resolve', ids, resolution: { at: Date.now() } })) {
      toast(
        t('markdownReader.notes.resolvedAll', '{{count}} comments resolved', {
          count: ids.length,
          defaultValue_one: '{{count}} comment resolved'
        }),
        {
          action: {
            label: t('markdownReader.undo', 'Undo'),
            onClick: () => void change(owner, { type: 'reopen', ids })
          }
        }
      )
    }
  }
  const hasAny = GROUPS.some((group) => groups[group].length > 0)
  const exportAll = (): void => {
    const name = filePath.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
    const title = (reader && documentTitle(reader.content)) ?? name
    const write = writtenNotes(notes)
    const listed = GROUPS.map((group) => ({
      label: names[group],
      comments: groups[group].map(write)
    }))
    downloadFile(
      `${title}-${t('markdownReader.notes.title', 'Comments')}.md`,
      new Blob([commentsText(filePath, title, listed, t)], { type: 'text/markdown' })
    )
  }
  const deleteResolved = async (): Promise<void> => {
    const ids = groups.resolved.map(({ id }) => id)
    const isSure = await confirm({
      title: t('markdownReader.notes.clearResolvedTitle', 'Delete {{count}} resolved comments?', {
        count: ids.length,
        defaultValue_one: 'Delete {{count}} resolved comment?'
      }),
      description: t(
        'markdownReader.notes.clearResolvedDescription',
        'Their replies are deleted too.'
      ),
      confirmLabel: t('markdownReader.notes.delete', 'Delete'),
      confirmVariant: 'destructive'
    })
    if (isSure && !(await appStoreActions.deleteDiffCommentsByIds(owner, ids).catch(() => false))) {
      toast.error(t('markdownReader.notes.clearFailed', "The comments weren't deleted. Try again."))
    }
  }

  return (
    <aside
      className={cn(
        'markdown-reader-panel is-notes',
        isOver && 'is-over',
        isSliding && 'is-sliding'
      )}
      inert={isLeaving}
      aria-label={t('markdownReader.notes.title', 'Comments')}
    >
      <div className="markdown-reader-notes-header">
        <h2>{t('markdownReader.notes.title', 'Comments')}</h2>
        {shown.length > 1 ? (
          <div className="markdown-reader-stepper">
            <button
              type="button"
              disabled={at === 0}
              aria-label={t('markdownReader.notes.previous', 'Previous comment')}
              title={t('markdownReader.notes.previousHint', 'Previous comment (K)')}
              onClick={() => pick(shown[at - 1]!)}
            >
              <ChevronUp aria-hidden />
            </button>
            <span>
              {at + 1}/{shown.length}
            </span>
            <button
              type="button"
              disabled={at === shown.length - 1}
              aria-label={t('markdownReader.notes.next', 'Next comment')}
              title={t('markdownReader.notes.nextHint', 'Next comment (J)')}
              onClick={() => pick(shown[at + 1]!)}
            >
              <ChevronDown aria-hidden />
            </button>
          </div>
        ) : null}
        {hasAny ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="markdown-reader-icon-button"
                aria-label={t('markdownReader.page.moreForComments', 'More for the comments')}
              >
                <Ellipsis aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {chosen === 'open' && shown.length > 0 ? (
                <DropdownMenuItem
                  disabled={support === 'unsupported'}
                  onSelect={() => void resolveAll()}
                >
                  <CircleCheck />
                  {t('markdownReader.notes.resolveAll', 'Resolve all open comments')}
                </DropdownMenuItem>
              ) : null}
              {shown.length > 0 ? (
                <DropdownMenuItem
                  onSelect={() =>
                    void copyMarkdownReviewNotesForAgent({
                      notes: shown,
                      content,
                      linesOf,
                      writeClipboardText: window.api.ui.writeClipboardText
                    })
                  }
                >
                  <Copy />
                  {t('markdownReader.notes.copyGroup', 'Copy comments: {{group}}', {
                    group: names[chosen]
                  })}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={exportAll}>
                <Download />
                {t('markdownReader.page.exportComments', 'Export all comments')}
              </DropdownMenuItem>
              {groups.resolved.length > 0 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => void deleteResolved()}>
                    <Trash2 />
                    {t('markdownReader.notes.clearResolved', 'Delete resolved comments…')}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {hasAny ? (
        <div className="markdown-reader-tabs is-notes">
          <ToggleGroup
            type="single"
            size="sm"
            variant="segmented-pill"
            value={chosen}
            onValueChange={(next) => {
              const group = GROUPS.find((known) => known === next)
              if (group) {
                setChosen(group)
              }
            }}
          >
            {GROUPS.map((group) => (
              <ToggleGroupItem key={group} value={group}>
                {names[group]}
                {groups[group].length > 0 ? <span>{groups[group].length}</span> : null}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      ) : null}
      <div className="relative">
        <DeletedMarkdownDrafts notes={notes.notes} />
      </div>
      {!hasAny ? (
        <Nothing
          title={t('markdownReader.notes.none', 'No comments yet')}
          hint={t('markdownReader.notes.noneHint', 'Select some text to write one')}
        />
      ) : shown.length === 0 ? (
        <Nothing title={nothing[chosen]} />
      ) : (
        <div ref={list} className="markdown-reader-notes">
          {shown.map((note, index) => (
            <NoteCard
              key={note.id}
              note={note}
              notes={notes}
              isActive={note.id === currentId}
              support={support}
              onPick={() => pick(note)}
              onDone={() => {
                const next = shown[index + 1] ?? shown[index - 1]
                // The text stays where it is.
                if (next && note.id === currentId) {
                  session?.update({ activeNoteId: next.id })
                }
              }}
            />
          ))}
        </div>
      )}
      {unsent.length > 0 ? (
        <div className="markdown-reader-send">
          <SendNotesSlot fitContent>
            <NotesSendMenu
              owner={owner}
              worktreeId={worktreeId}
              groupId={worktreeId}
              modeIdParts={['markdown-notes', worktreeId, filePath, 'reader']}
              scopes={scopes}
              noun="comments"
              batchTrigger={{ side: 'top' }}
              onDelivered={(sent, to) => deliverNotes(owner, sent, to)}
            />
          </SendNotesSlot>
        </div>
      ) : null}
    </aside>
  )
}
