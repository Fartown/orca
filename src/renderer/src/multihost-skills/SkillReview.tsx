import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { splitMarkdownTopLevelBlocks } from '@/components/comment-markdown/markdown-top-level-blocks'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkbenchFile } from '../../../shared/multihost-skills/workbench-contract'
import {
  packageKey,
  readWorkbenchState,
  useWorkbenchState,
  type SkillLocation,
  type SkillNote
} from './skill-workbench-state'
import { SkillNoteDelivery } from './SkillNoteDelivery'

export function SkillReview({
  location,
  name,
  file,
  version
}: {
  location: SkillLocation
  name: string
  file: WorkbenchFile
  version: string | null
}) {
  const t = useTranslate()
  const key = `notes${packageKey(location, name)}`
  const [notes, setNotes] = useWorkbenchState<SkillNote[]>(key, [])
  const [line, setLine] = useState<number>()
  const [comment, setComment] = useState('')
  const previewable = file.encoding === 'utf8' && file.content.length <= 250_000
  const blocks = useMemo(
    () => (previewable ? splitMarkdownTopLevelBlocks(file.content, null).blocks : []),
    [file.content, previewable]
  )
  const selected = blocks.find((block) => block.line === line)
  const save = () => {
    if (!selected || !comment.trim()) {
      return
    }
    const quote = selected.text.trimEnd()
    const note = {
      id: createNonSecureContextUuid(),
      path: file.path,
      line: selected.line,
      endLine: selected.line + quote.split('\n').length - 1,
      quote,
      comment: comment.trim(),
      source: 'markdown',
      version
    }
    setNotes([...readWorkbenchState<SkillNote[]>(key, []), note])
    setLine(undefined)
    setComment('')
  }
  return (
    <section className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      {previewable ? (
        blocks.map((block) => (
          <div key={block.start} className="group flex gap-2">
            <Button
              variant="ghost"
              size="xs"
              className="shrink-0"
              aria-label={t('multihostSkills.noteAt', 'Annotate line {{line}}', {
                line: block.line
              })}
              aria-pressed={line === block.line}
              onClick={() => setLine(block.line)}
            >
              L{block.line}
            </Button>
            <CommentMarkdown className="min-w-0 flex-1" content={block.text} />
          </div>
        ))
      ) : (
        <p>{t('multihostSkills.noPreview', 'Preview is unavailable for this file.')}</p>
      )}
      {selected && (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <blockquote className="line-clamp-3 border-l pl-2 text-muted-foreground">
            {selected.text}
          </blockquote>
          <Textarea
            autoFocus
            value={comment}
            aria-label={t('multihostSkills.reviewNote', 'Review note')}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setLine(undefined)
              }
            }}
          />
          <Button type="submit" size="sm" disabled={!comment.trim()}>
            {t('multihostSkills.addNote', 'Add note')}
          </Button>
        </form>
      )}
      {notes.map((note) => (
        <article key={note.id} className="rounded-md border p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs">
              {t('multihostSkills.lineLocation', '{{path}} · Lines {{start}}–{{end}}', {
                path: note.path,
                start: note.line,
                end: note.endLine
              })}
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setNotes(notes.filter((other) => other.id !== note.id))}
            >
              {t('multihostSkills.removeNote', 'Remove note')}
            </Button>
          </div>
          <blockquote className="line-clamp-3 whitespace-pre-wrap border-l pl-2 text-muted-foreground">
            {note.quote}
          </blockquote>
          <p className="whitespace-pre-wrap">{note.comment}</p>
        </article>
      ))}
      {notes.length > 0 && (
        <SkillNoteDelivery key={key} location={location} name={name} notes={notes} />
      )}
    </section>
  )
}
