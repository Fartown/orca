import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { skillReviewBlocks } from './skill-review-blocks'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkbenchFile } from '../../../shared/multihost-skills/workbench-contract'
import {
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
  noteKey: key,
  agentLabel,
  version
}: {
  location: SkillLocation
  name: string
  noteKey: string
  agentLabel?: string
  file: WorkbenchFile
  version: string | null
}) {
  const t = useTranslate()
  const [notes, setNotes] = useWorkbenchState<SkillNote[]>(key, [])
  const [anchor, setAnchor] = useState<{ path: string; line: number; text: string }>()
  const [limit, setLimit] = useState(160)
  const [comment, setComment] = useWorkbenchState<string>(
    `comment${key}/${file.path}/${anchor?.line ?? 0}`,
    ''
  )
  const previewable = file.encoding === 'utf8' && file.content.length <= 250_000
  const blocks = useMemo(
    () => (previewable ? skillReviewBlocks(file.path, file.content) : []),
    [file.path, file.content, previewable]
  )
  const selected =
    anchor?.path === file.path &&
    blocks.find((block) => block.line === anchor.line && block.text === anchor.text)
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
      source: [agentLabel, selected.kind].filter(Boolean).join(' · '),
      version
    }
    setNotes([...readWorkbenchState<SkillNote[]>(key, []), note])
    setAnchor(undefined)
    setComment('')
  }
  return (
    <section className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      {previewable && (
        <p className="text-xs text-muted-foreground">
          {t(
            'multihostSkills.reviewHint',
            'Select a line number to add a note. Saved notes appear below the file.'
          )}
        </p>
      )}
      {previewable ? (
        blocks.slice(0, limit).map((block) => (
          <div key={block.line} className="shrink-0">
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="xs"
                className="shrink-0"
                aria-label={t('multihostSkills.noteAt', 'Annotate line {{line}}', {
                  line: block.line
                })}
                aria-pressed={anchor?.line === block.line}
                onClick={() => {
                  setAnchor({ path: file.path, line: block.line, text: block.text })
                }}
              >
                L{block.line}
              </Button>
              {block.kind === 'markdown' ? (
                <CommentMarkdown
                  className="min-w-0 flex-1"
                  content={block.text}
                  unknownHtmlAsText
                />
              ) : (
                <pre
                  className={
                    block.kind === 'metadata'
                      ? 'min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs'
                      : 'min-w-0 flex-1 overflow-x-auto font-mono text-xs'
                  }
                >
                  <code>{block.text}</code>
                </pre>
              )}
            </div>
            {selected && selected.line === block.line && (
              <form
                className="ml-10 grid gap-2"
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
                      setAnchor(undefined)
                    }
                  }}
                />
                <Button type="submit" size="sm" disabled={!comment.trim()}>
                  {t('multihostSkills.addNote', 'Add note')}
                </Button>
              </form>
            )}
          </div>
        ))
      ) : (
        <p>{t('multihostSkills.noPreview', 'Preview is unavailable for this file.')}</p>
      )}
      {blocks.length > limit && (
        <Button variant="ghost" size="sm" onClick={() => setLimit(limit + 160)}>
          {t('multihostSkills.moreLines', 'Show more lines')}
        </Button>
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
