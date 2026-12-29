import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import type { NoteLines } from '../../shared/markdown-reader/note-place'
import { readShareNote, SHARE_NOTE_ID_PREFIX } from '../../shared/markdown-reader/share-note'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'

/** A comment kept in the workspace, as `orca file comments` lists it. */
export type WorkspaceComment = {
  id: string
  /** Relative to the workspace. */
  file: string
  /** `share-link`: written by someone outside through a shared link; `orca`: written in this Orca. */
  source: 'orca' | 'share-link'
  status: 'unresolved' | 'resolved'
  body: string
  startLine: number
  endLine: number
  /** `current` and `text-edited`: the lines the text is on now. Otherwise they are those it had when this was written. */
  lines: 'current' | 'text-edited' | 'text-changed' | 'not-checked'
  quote?: string
  sentTo?: string
  resolvedBy?: string
  replies: { id: string; author: string | null; body: string; createdAt: string }[]
}

export function workspaceComment(note: DiffComment, now?: NoteLines): WorkspaceComment {
  return {
    id: note.id,
    file: note.filePath,
    source: note.id.startsWith(SHARE_NOTE_ID_PREFIX) ? 'share-link' : 'orca',
    status: note.resolved ? 'resolved' : 'unresolved',
    body: readShareNote(note)?.text ?? note.body,
    startLine: now?.startLine ?? note.startLine ?? note.lineNumber,
    endLine: now?.endLine ?? note.lineNumber,
    lines: !now
      ? 'not-checked'
      : !now.isFound
        ? 'text-changed'
        : now.isEdited
          ? 'text-edited'
          : 'current',
    ...(note.selectedText && { quote: note.selectedText }),
    ...(note.sentAt && note.sentTo && { sentTo: note.sentTo }),
    ...(note.resolved?.by && { resolvedBy: note.resolved.by }),
    replies: (note.replies ?? []).map((reply) => ({
      id: reply.id,
      author: reply.fromReader ? 'Reader' : (reply.author ?? null),
      body: reply.body,
      createdAt: new Date(reply.createdAt).toISOString()
    }))
  }
}

const block = (text: string, indent: string): string =>
  escapeTerminalControlCharacters(text)
    .split('\n')
    .map((line) => indent + line)
    .join('\n')

const WHEN_WRITTEN = {
  current: '',
  'text-edited': '; that text was edited since',
  'text-changed': ' when this was written; that text has changed since',
  'not-checked': ' when this was written'
}

function formatComment(comment: WorkspaceComment): string {
  const { file, startLine, endLine, sentTo, resolvedBy } = comment
  const at = !endLine ? '' : startLine === endLine ? `:${endLine}` : `:${startLine}-${endLine}`
  const facts = [
    comment.status === 'resolved' && resolvedBy ? `resolved by ${resolvedBy}` : comment.status,
    ...(comment.status === 'unresolved' && sentTo ? [`sent to ${sentTo}`] : []),
    ...(comment.source === 'share-link' ? ['from a share link'] : [])
  ]
  return [
    escapeTerminalControlCharacters(file + (at && at + WHEN_WRITTEN[comment.lines]), true),
    escapeTerminalControlCharacters(`  ${comment.id}  ${facts.join(', ')}`, true),
    ...(comment.quote ? [block(comment.quote, '  > ')] : []),
    block(comment.body, '  '),
    ...comment.replies.map((reply) => block(`${reply.author ?? 'User'}: ${reply.body}`, '    '))
  ].join('\n')
}

export const formatWorkspaceComments = (comments: readonly WorkspaceComment[]): string =>
  [
    ...comments.map(formatComment),
    'Answer one with `orca file comments reply <comment-id> --body "<text>"`; once it is handled, run `orca file comments resolve <comment-id>`.'
  ].join('\n\n')
