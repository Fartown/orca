import { randomUUID } from 'node:crypto'
import {
  NOTE_REPLY_BODY_MAX_LENGTH,
  type NoteThreadChange
} from '../../shared/markdown-reader/note-thread'
import { showsNoteThreadChange } from '../../shared/markdown-reader/note-thread-changes'
import type { CommandHandler } from '../dispatch/dispatch'
import { rejectRemoteSelectionFlags } from '../dispatch/remote-selection-flag-rejection'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import {
  callerAgentName,
  changeWorkspaceNote,
  findWorkspaceNote,
  readCurrentWorkspace,
  workspaceComment
} from './workspace-notes'

function noteCommand(op: 'reply' | 'resolve'): CommandHandler {
  return async (ctx) => {
    rejectRemoteSelectionFlags(ctx.flags, 'comment commands; run them in the workspace itself.')
    const text = (name: string): string | undefined => {
      const value = ctx.flags.get(name)
      return typeof value === 'string' && value.trim() ? value.trim() : undefined
    }
    const id = text('id')
    const body = text('body')
    if (!id) {
      throw new RuntimeClientError(
        'invalid_argument',
        `Missing the comment ID: orca file comments ${op} <comment-id>. \`orca file comments <file> --json\` lists the IDs.`
      )
    }
    if (!body && (op === 'reply' || ctx.flags.has('body'))) {
      throw new RuntimeClientError('invalid_argument', 'Missing the reply text: --body <text>.')
    }
    if (body && body.length > NOTE_REPLY_BODY_MAX_LENGTH) {
      throw new RuntimeClientError(
        'invalid_argument',
        `The reply has ${body.length} characters; the limit is ${NOTE_REPLY_BODY_MAX_LENGTH}.`
      )
    }
    const workspace = await readCurrentWorkspace(ctx)
    const note = findWorkspaceNote(workspace.notes, id)
    const author = await callerAgentName(ctx)
    const at = Date.now()
    const changes: NoteThreadChange[] = [
      ...(body
        ? [
            {
              type: 'reply' as const,
              id: note.id,
              reply: { id: randomUUID(), body, author, createdAt: at }
            }
          ]
        : []),
      ...(op === 'resolve'
        ? [{ type: 'resolve' as const, ids: [note.id], resolution: { at, by: author } }]
        : [])
    ]
    const response = await changeWorkspaceNote(ctx, workspace.selector, note.id, changes)
    const saved = response.result
    if (!saved || !changes.every((change) => showsNoteThreadChange([saved], change))) {
      throw new RuntimeClientError(
        'comment_not_saved',
        saved
          ? 'Orca did not save this. Update Orca on this computer, then try again.'
          : `Comment ${id} was deleted before this could be saved.`
      )
    }
    printResult({ ...response, result: { comment: workspaceComment(saved) } }, ctx.json, () =>
      op === 'reply'
        ? `Replied to comment ${note.id}.`
        : `Resolved comment ${note.id}${body ? ' with a reply' : ''}.`
    )
  }
}

export const MARKDOWN_NOTE_HANDLERS: Record<string, CommandHandler> = {
  'file comments reply': noteCommand('reply'),
  'file comments resolve': noteCommand('resolve')
}
