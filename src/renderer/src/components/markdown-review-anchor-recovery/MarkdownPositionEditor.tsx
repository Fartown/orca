import { getDiffCommentLineMetaLabel } from '../diff-comments/diff-comment-line-meta-label'
import { useCallback, useEffect, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import {
  diffCommentOwnerKey,
  type DiffCommentOwner
} from '@/store/slices/diff-comments/diff-comment-owner'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import {
  markdownNoteAnchor,
  sameMarkdownRevision
} from '../../../../shared/markdown-review-anchor-recovery/markdown-note'
import { getRichMarkdownCommentBlocks } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
import { getRichMarkdownSelectionVisibleText } from '../editor/rich-markdown/review/rich-markdown-visible-text-map'
import { captureRichMarkdownPosition } from './rich-markdown-anchor-document'
import type { MarkdownTarget } from './move-markdown-note'

function readRichSelection(editor: Editor, offset: number): MarkdownTarget | null {
  if (editor.isDestroyed || editor.state.selection.empty) {
    return null
  }
  const { from, to } = editor.state.selection
  const selectedText = getRichMarkdownSelectionVisibleText(editor.state)
  const blocks = getRichMarkdownCommentBlocks(editor).filter((b) => b.to > from && b.from < to)
  if (!blocks.length || !selectedText) {
    return null
  }
  const markdownAnchor = captureRichMarkdownPosition(editor, { from, to, selectedText })
  if (!markdownAnchor) {
    return null
  }
  const startLine = blocks[0]!.startLine + offset
  const lineNumber = blocks.at(-1)!.endLine + offset
  return {
    lineNumber,
    startLine: startLine === lineNumber ? undefined : startLine,
    selectedText,
    markdownAnchor
  }
}

export function useMarkdownPositionChange(
  owner: DiffCommentOwner | null,
  filePath: string,
  notes: readonly DiffComment[]
) {
  const key = owner ? JSON.stringify([diffCommentOwnerKey(owner), filePath]) : null
  const [draft, setDraft] = useState<{ key: string; note: DiffComment } | null>(null)
  const note = draft?.key === key && notes.some((n) => n.id === draft.note.id) ? draft.note : null
  return {
    note,
    start: (next: DiffComment) => key && setDraft({ key, note: next }),
    cancel: () => setDraft(null)
  }
}

export function MarkdownPositionActions({
  comment,
  start,
  disabled
}: {
  comment: DiffComment
  start: (note: DiffComment) => void
  disabled: boolean
}) {
  const t = useTranslate()
  const original = markdownNoteAnchor(comment)?.original
  const initial = t('markdownReviewAnchorRecovery.initial', 'Original selection')
  return (
    <div className="flex items-center justify-end gap-1" data-orca-export-hide="true">
      {original ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button size="xs" variant="ghost">
              {initial}
            </Button>
          </PopoverTrigger>
          <PopoverContent>
            <div className="max-h-60 overflow-y-auto scrollbar-editor text-xs">
              <div className="mb-1 font-medium">
                {initial} ·{' '}
                {getDiffCommentLineMetaLabel(
                  { startLine: original.startLine, lineNumber: original.endLine },
                  t
                )}
              </div>
              <div className="whitespace-pre-wrap break-words">{original.quote}</div>
            </div>
          </PopoverContent>
        </Popover>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={disabled}
        onClick={() => start(comment)}
      >
        {t('markdownReviewAnchorRecovery.move', 'Change position')}
      </Button>
    </div>
  )
}

type Props = {
  owner: DiffCommentOwner
  comment: DiffComment
  notes: readonly DiffComment[]
  editor?: Editor
  offset?: number
  readSelection?: () => MarkdownTarget | null
  onCancel: () => void
}

export function MarkdownPositionEditor({
  owner,
  comment,
  notes,
  editor,
  offset = 0,
  readSelection,
  onCancel
}: Props) {
  const t = useTranslate()
  const [target, setTarget] = useState<MarkdownTarget | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const close = useCallback(() => {
    if (editor && !editor.isDestroyed && !editor.state.selection.empty) {
      editor.commands.setTextSelection(editor.state.selection.from)
    }
    window.getSelection()?.removeAllRanges()
    onCancel()
  }, [editor, onCancel])
  const current = notes.find((n) => n.id === comment.id)
  const changed = !current || !sameMarkdownRevision(current, comment)
  useEffect(() => {
    function update() {
      setTarget(editor ? readRichSelection(editor, offset) : (readSelection?.() ?? null))
    }
    function clear() {
      setTarget(null)
    }
    if (editor) {
      editor.on('selectionUpdate', update)
      editor.on('update', clear)
    }
    // A drag can restore the same ProseMirror selection after cancelling.
    let frame = 0
    function nativeSelection() {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const selection = window.getSelection()
        if (
          editor &&
          (editor.isDestroyed ||
            !selection ||
            selection.isCollapsed ||
            !editor.view.dom.contains(selection.anchorNode))
        ) {
          clear()
          return
        }
        update()
      })
    }
    document.addEventListener('selectionchange', nativeSelection)
    document.addEventListener('pointerup', nativeSelection)
    return () => {
      window.cancelAnimationFrame(frame)
      editor?.off('selectionUpdate', update)
      editor?.off('update', clear)
      document.removeEventListener('selectionchange', nativeSelection)
      document.removeEventListener('pointerup', nativeSelection)
    }
  }, [editor, offset, readSelection])
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (!saving && event.key === 'Escape') {
        event.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', cancel)
    return () => document.removeEventListener('keydown', cancel)
  }, [close, saving])
  const save = async () => {
    if (!target || changed || saving) {
      return
    }
    const latest = editor ? readRichSelection(editor, offset) : readSelection?.()
    if (!latest || JSON.stringify(latest) !== JSON.stringify(target)) {
      setFailed(true)
      setTarget(null)
      return
    }
    setSaving(true)
    try {
      if (await appStoreActions.moveMarkdownNote(owner, comment, target)) {
        close()
      } else {
        setFailed(true)
      }
    } catch {
      setFailed(true)
    }
    setSaving(false)
  }
  return (
    <div
      data-markdown-move=""
      data-orca-export-hide="true"
      className="absolute right-4 top-12 z-40 flex max-h-[70%] w-64 max-w-full flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-popover p-3 text-xs text-popover-foreground shadow-floating scrollbar-editor"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="font-medium">{t('markdownReviewAnchorRecovery.move', 'Change position')}</div>
      <div className="text-muted-foreground">
        {t(
          'markdownReviewAnchorRecovery.private',
          'Only the workspace note changes. The shared page stays unchanged.'
        )}
      </div>
      <div className="line-clamp-3 break-words border-l-2 border-border pl-2">
        {comment.selectedText || comment.body}
      </div>
      <div role="status">
        {target ? (
          <>
            <div className="mb-1 text-muted-foreground">
              {t('markdownReviewAnchorRecovery.newSelection', 'New selection')} ·{' '}
              {getDiffCommentLineMetaLabel(target, t)}
            </div>
            <div className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words scrollbar-editor">
              {target.selectedText}
            </div>
          </>
        ) : (
          t('markdownReviewAnchorRecovery.select', 'Select the new text in the document.')
        )}
      </div>
      {changed || failed ? (
        <div role="alert" className="text-destructive">
          {t(
            'markdownReviewAnchorRecovery.failed',
            'Position not saved. Check the note and select the text again.'
          )}
        </div>
      ) : null}
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="sm" disabled={saving} onClick={close}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button size="sm" disabled={!target || saving || changed} onClick={() => void save()}>
          {saving
            ? t('markdownReviewAnchorRecovery.saving', 'Saving…')
            : t('markdownReviewAnchorRecovery.confirm', 'Confirm position')}
        </Button>
      </div>
    </div>
  )
}
