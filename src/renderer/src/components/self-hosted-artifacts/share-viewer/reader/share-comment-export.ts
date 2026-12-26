import type { ArtifactShareComment } from '../../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import type { Translate } from '@/i18n/use-translate'

export const shareCommentText = (
  { quote, body, replies }: ArtifactShareComment,
  t: Translate
): string =>
  [
    ...(quote ? [`> ${quote.replaceAll('\n', '\n> ')}\n`] : []),
    body,
    ...(replies ?? []).map(
      (reply) => `- ${t('markdownReader.page.replyLine', 'Reply: {{text}}', { text: reply.body })}`
    )
  ].join('\n')

export function shareCommentsText(
  title: string,
  groups: readonly { label: string; comments: readonly ArtifactShareComment[] }[],
  t: Translate
): string {
  return [
    `# ${t('markdownReader.page.commentsOn', 'Comments on “{{title}}”', { title })}`,
    ...groups
      .filter(({ comments }) => comments.length > 0)
      .flatMap(({ label, comments }) => [
        `## ${t('markdownReader.page.exportGroup', '{{label}} ({{count}})', { label, count: comments.length })}`,
        ...comments.map((comment) => shareCommentText(comment, t))
      ])
  ].join('\n\n')
}

export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
