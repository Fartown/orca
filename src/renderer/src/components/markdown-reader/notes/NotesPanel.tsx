import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Ellipsis, PanelRightClose } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/class-names'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import { useTranslate } from '@/i18n/use-translate'
import {
  formatMarkdownReviewNotes,
  type MarkdownReviewNote
} from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { copyMarkdownReviewNotesForAgent } from '@/lib/editor/markdown/review-notes/markdown-review-note-copy'
import { appStoreActions } from '@/store/actions'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import { isUnsentNote } from '../../../../../shared/markdown-reader/note-thread'
import { useConfirmationDialog } from '../../dismiss/confirmation/confirmation-dialog-context'
import { NotesSendMenu } from '../../editor/review-note-delivery/NotesSendMenu'
import { SendNotesSlot } from '../../editor/review-note-delivery/SendNotesButton'
import {
  DeletedMarkdownDrafts,
  MarkdownReviewDrafts
} from '../../markdown-review-anchor-recovery/MarkdownReviewDrafts'
import { useNoteThreadSupport } from '../note-threads/use-note-thread-support'
import { useReaderSession, useReaderSnapshot, type ReaderNotes } from '../reader-session'
import { deliverNotes } from './deliver-notes'
import { NoteCard } from './NoteCard'
import { noteGroup, notesInOrder, type NoteGroup } from './notes-in-order'

const GROUPS: readonly NoteGroup[] = ['open', 'resolved', 'outdated']

function useNoteGroups(notes: ReaderNotes): Record<NoteGroup, MarkdownReviewNote[]> {
  return useMemo(() => {
    const groups: Record<NoteGroup, MarkdownReviewNote[]> = { open: [], resolved: [], outdated: [] }
    for (const note of notesInOrder(notes)) {
      groups[noteGroup(note, notes.states.get(note.id))].push(note)
    }
    return groups
  }, [notes])
}

export function NotesPanel({
  notes,
  isOver,
  onClose
}: {
  notes: ReaderNotes
  /** On top of the text rather than beside it. */
  isOver: boolean
  onClose: () => void
}): React.JSX.Element {
  return (
    <MarkdownReviewDrafts owner={notes.owner} filePath={notes.filePath}>
      <NotesList notes={notes} isOver={isOver} onClose={onClose} />
    </MarkdownReviewDrafts>
  )
}

function NotesList({ notes, isOver, onClose }: Parameters<typeof NotesPanel>[0]) {
  const t = useTranslate()
  const session = useReaderSession()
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
  const at = shown.findIndex(({ id }) => id === activeId)
  const active = at === -1 ? null : shown[at]!

  useEffect(() => {
    notes.mark(active)
    return () => notes.mark(null)
  }, [notes, active])
  useEffect(() => {
    if (activeId) {
      list.current
        ?.querySelector(`[data-markdown-reader-note="${CSS.escape(activeId)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: motionSafeScrollBehavior() })
    }
  }, [activeId, chosen])

  const pick = (note: DiffComment): void => {
    session?.update({ activeNoteId: note.id })
    notes.scrollTo(note)
  }
  const { owner, content, worktreeId, filePath } = notes
  const unsent = useMemo(() => groups.open.filter(isUnsentNote), [groups])
  const scopes = useMemo(
    () => [
      {
        id: 'all',
        label: t('markdownReader.notes.unsent', 'Comments that were not sent yet'),
        notes: unsent,
        formatPrompt: (sent: readonly MarkdownReviewNote[]) =>
          formatMarkdownReviewNotes(sent, content, { canReply: support !== 'unsupported' })
      }
    ],
    [t, unsent, content, support]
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
      className={cn('markdown-reader-panel is-notes', isOver && 'is-over')}
      aria-label={t('markdownReader.notes.title', 'Comments')}
    >
      <div className="markdown-reader-panel-header">
        <span className="markdown-reader-panel-title">
          {t('markdownReader.notes.title', 'Comments')}
        </span>
        <span className="ml-auto flex items-center">
          {shown.length > 0 ? (
            <>
              <span className="markdown-reader-step">
                {at + 1}/{shown.length}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={at === 0}
                aria-label={t('markdownReader.notes.previous', 'Previous comment')}
                title={t('markdownReader.notes.previousHint', 'Previous comment (K)')}
                onClick={() => pick(shown[at === -1 ? shown.length - 1 : at - 1]!)}
              >
                <ChevronUp />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={at === shown.length - 1}
                aria-label={t('markdownReader.notes.next', 'Next comment')}
                title={t('markdownReader.notes.nextHint', 'Next comment (J)')}
                onClick={() => pick(shown[at + 1]!)}
              >
                <ChevronDown />
              </Button>
            </>
          ) : null}
          {hasAny ? (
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
                  disabled={groups.open.length === 0 || support === 'unsupported'}
                  onSelect={() => void resolveAll()}
                >
                  {t('markdownReader.notes.resolveAll', 'Resolve all open comments')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={shown.length === 0}
                  onSelect={() =>
                    void copyMarkdownReviewNotesForAgent({
                      notes: shown,
                      content,
                      writeClipboardText: window.api.ui.writeClipboardText
                    })
                  }
                >
                  {t('markdownReader.notes.copyGroup', 'Copy the comments listed here')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  disabled={groups.resolved.length === 0}
                  onSelect={() => void deleteResolved()}
                >
                  {t('markdownReader.notes.clearResolved', 'Delete resolved comments…')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('markdownReader.notes.close', 'Hide comments')}
            title={t('markdownReader.notes.close', 'Hide comments')}
            onClick={onClose}
          >
            <PanelRightClose />
          </Button>
        </span>
      </div>
      <div className="markdown-reader-tabs is-row">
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
              {groups[group].length > 0 ? (
                <span className="ml-1 tabular-nums opacity-60">{groups[group].length}</span>
              ) : null}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="relative">
        <DeletedMarkdownDrafts notes={notes.notes} />
      </div>
      <div ref={list} className="markdown-reader-notes scrollbar-editor">
        {shown.length === 0 ? (
          <div className="markdown-reader-empty">
            <p>
              {hasAny
                ? t('markdownReader.notes.noneHere', 'Nothing here')
                : t('markdownReader.notes.none', 'No comments yet')}
            </p>
            {hasAny ? null : (
              <p>{t('markdownReader.notes.noneHint', 'Select some text to write one')}</p>
            )}
          </div>
        ) : (
          shown.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              notes={notes}
              group={chosen}
              isActive={note.id === activeId}
              support={support}
              onPick={() => pick(note)}
            />
          ))
        )}
      </div>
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
