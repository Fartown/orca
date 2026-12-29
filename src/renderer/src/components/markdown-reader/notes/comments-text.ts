import type { Translate } from '@/i18n/use-translate'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import { noteLinesIn } from '../../../../../shared/markdown-reader/note-lines'
import { placeOfNote, type NoteLines } from '../../../../../shared/markdown-reader/note-place'
import { readShareNote } from '../../../../../shared/markdown-reader/share-note'
import type { ReaderNotes } from '../reader-session'

export type WrittenComment = {
  id: string
  quote?: string
  body: string
  replies?: readonly { body: string }[]
  lines: NoteLines
}

/** Notes kept in Orca, with the lines that each is on now. */
export function writtenNotes({
  content,
  linesOf
}: Pick<ReaderNotes, 'content' | 'linesOf'>): (note: DiffComment) => WrittenComment {
  const place = noteLinesIn(content)
  return (note) => ({
    id: note.id,
    quote: note.selectedText,
    body: readShareNote(note)?.text ?? note.body,
    replies: note.replies,
    lines: place(placeOfNote(note), linesOf?.(note))
  })
}

function linesText({ startLine, endLine, isFound, isEdited }: NoteLines, t: Translate): string {
  const lines =
    startLine === endLine
      ? t('markdownReader.commentText.line', 'line {{line}}', { line: startLine })
      : t('markdownReader.commentText.lines', 'lines {{start}}–{{end}}', {
          start: startLine,
          end: endLine
        })
  if (isFound) {
    return isEdited
      ? t('markdownReader.commentText.edited', '{{lines}}; that text was edited since', { lines })
      : lines
  }
  return t(
    'markdownReader.commentText.moved',
    '{{lines}} when the comment was written; that text has changed since',
    { lines }
  )
}

const written = ({ id, quote, body, replies = [] }: WrittenComment, t: Translate): string[] => [
  ...(quote ? [`> ${quote.replaceAll('\n', '\n> ')}`] : []),
  body,
  ...(replies.length > 0
    ? [
        replies
          .map(
            (reply) =>
              `- ${t('markdownReader.page.replyLine', 'Reply: {{text}}', { text: reply.body })}`
          )
          .join('\n')
      ]
    : []),
  t('markdownReader.commentText.id', 'Comment ID: {{id}}', { id })
]

/** What an agent in the workspace needs to answer. The page cannot know whether one reads it. */
const answering = (id: string, t: Translate): string =>
  t(
    'markdownReader.commentText.answering',
    'An agent can reply with `{{reply}}`, and mark it as resolved with `{{resolve}}`.',
    {
      reply: `orca file comments reply ${id} --body "…"`,
      resolve: `orca file comments resolve ${id}`
    }
  )

export const commentText = (file: string, comment: WrittenComment, t: Translate): string =>
  [
    t('markdownReader.commentText.place', '{{file}}, {{lines}}', {
      file,
      lines: linesText(comment.lines, t)
    }),
    ...written(comment, t),
    answering(comment.id, t)
  ].join('\n\n')

/** Comments on a document as a document of their own. */
export function commentsText(
  file: string,
  title: string,
  groups: readonly { label: string; comments: readonly WrittenComment[] }[],
  t: Translate
): string {
  return [
    `# ${t('markdownReader.page.commentsOn', 'Comments on “{{title}}”', { title })}`,
    t('markdownReader.commentText.file', 'File: {{file}}', { file }),
    ...groups
      .filter(({ comments }) => comments.length > 0)
      .flatMap(({ label, comments }) => [
        `## ${t('markdownReader.page.exportGroup', '{{label}} ({{count}})', { label, count: comments.length })}`,
        ...comments.flatMap((comment) => [
          `### ${linesText(comment.lines, t)}`,
          ...written(comment, t)
        ])
      ]),
    answering(t('markdownReader.commentText.anyId', 'ID'), t)
  ].join('\n\n')
}
