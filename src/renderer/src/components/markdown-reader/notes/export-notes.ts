import type { Translate } from '@/i18n/use-translate'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import { readShareNote } from '../../../../../shared/markdown-reader/share-note'

const noteText = (note: DiffComment, t: Translate): string =>
  [
    ...(note.selectedText ? [`> ${note.selectedText.replaceAll('\n', '\n> ')}\n`] : []),
    readShareNote(note)?.text ?? note.body,
    ...(note.replies ?? []).map(
      ({ body }) => `- ${t('markdownReader.page.replyLine', 'Reply: {{text}}', { text: body })}`
    )
  ].join('\n')

/** All notes on a document as a document of their own, as a shared page exports them. */
export const notesText = (
  title: string,
  groups: readonly { label: string; notes: readonly DiffComment[] }[],
  t: Translate
): string =>
  [
    `# ${t('markdownReader.page.commentsOn', 'Comments on “{{title}}”', { title })}`,
    ...groups
      .filter(({ notes }) => notes.length > 0)
      .flatMap(({ label, notes }) => [
        `## ${t('markdownReader.page.exportGroup', '{{label}} ({{count}})', { label, count: notes.length })}`,
        ...notes.map((note) => noteText(note, t))
      ])
  ].join('\n\n')
