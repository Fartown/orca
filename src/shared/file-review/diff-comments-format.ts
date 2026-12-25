import type { DiffComment } from './diff-comment-types'

function isMarkdownComment(comment: Pick<DiffComment, 'source'>): boolean {
  return comment.source === 'markdown'
}

// Keep the pasted review-note contract deterministic and quote-safe across clients/agents.
export function formatDiffComment(c: DiffComment): string {
  const escaped = c.body
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
  const locationLabel =
    c.lineNumber === 0
      ? 'Scope: file'
      : c.startLine !== undefined && c.startLine !== c.lineNumber
        ? `Lines: ${c.startLine}-${c.lineNumber}`
        : `Line: ${c.lineNumber}`
  if (!isMarkdownComment(c)) {
    return [`File: ${c.filePath}`, locationLabel, `User comment: "${escaped}"`].join('\n')
  }
  // Line numbers go stale once the file is edited; the text the note was left on still locates it.
  const excerpt = c.selectedText?.trim()
  const target = c.htmlAnchor?.html
  const region = target?.element?.region
  const excerptLabel = target?.element
    ? 'Element'
    : target && target.length > (excerpt?.length ?? 0)
      ? 'Excerpt (truncated)'
      : 'Excerpt'
  return [
    `File: ${c.filePath}`,
    c.htmlAnchor ? 'Source: html' : 'Source: markdown',
    !c.htmlAnchor
      ? locationLabel
      : c.lineNumber
        ? `At capture: ${locationLabel} (verify against current HTML)`
        : 'Source line unknown',
    ...(excerpt ? [`${excerptLabel}:\n${quoteMarkdownNoteExcerpt(excerpt)}`] : []),
    ...(region
      ? [
          `Region at capture (relative x, y, width, height): ${region.x}, ${region.y}, ${region.width}, ${region.height}`
        ]
      : []),
    `User comment: "${escaped}"`
  ].join('\n')
}

export function quoteMarkdownNoteExcerpt(text: string): string {
  return `> ${text.replace(/\r\n|\r|\n/g, '\n> ')}`
}

export function formatDiffComments(comments: readonly DiffComment[]): string {
  return comments.map(formatDiffComment).join('\n\n')
}
