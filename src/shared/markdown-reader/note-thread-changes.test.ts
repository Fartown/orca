import { describe, expect, it } from 'vitest'
import { applyDiffCommentWrite } from '../file-review/diff-comment-mutation'
import { DiffCommentSchema } from '../file-review/diff-comment-schema'
import type { DiffComment } from '../file-review/diff-comment-types'
import { FolderWorkspaceUpdate } from '../rpc-contract/workspaces/folder-workspace-params'
import { WorktreeSet } from '../rpc-contract/workspaces/worktree-params'
import type { NoteReply, NoteThreadChange } from './note-thread'

const agentReply: NoteReply = { id: 'r1', body: 'Done.', author: 'Claude', createdAt: 5 }
const userReply: NoteReply = { id: 'r2', body: 'Not quite.', createdAt: 6 }

const plain: DiffComment = {
  id: 'n1',
  worktreeId: 'repo::/work',
  filePath: 'plan.md',
  source: 'markdown',
  lineNumber: 3,
  body: 'Shorten this.',
  createdAt: 1,
  side: 'modified'
}
const sent: DiffComment = { ...plain, sentAt: 4, sentTo: 'Claude' }
const threaded: DiffComment = {
  ...sent,
  replies: [agentReply],
  resolved: { at: 7, by: 'Claude' }
}

/** What a client that predates threads reads and sends back. */
function asOldClient(note: DiffComment): DiffComment {
  const { replies: _replies, resolved: _resolved, sentTo: _sentTo, ...known } = note
  return known
}

describe('list writes from clients that do not know threads', () => {
  const base = asOldClient(threaded)
  const edited = { ...base, body: 'Shorten this a lot.', sentAt: undefined, updatedAt: 9 }
  const expected = {
    ...plain,
    body: 'Shorten this a lot.',
    updatedAt: 9,
    sentAt: undefined,
    replies: [agentReply],
    resolved: { at: 7, by: 'Claude' }
  }

  it('keep the replies and the resolution when the text is edited, and drop who it was sent to', () => {
    const [withBase] = applyDiffCommentWrite([threaded], {
      diffComments: [edited],
      diffCommentsBase: [base]
    })!
    expect(withBase).toEqual(expected)
    expect(withBase).not.toHaveProperty('sentTo')
    expect(applyDiffCommentWrite([threaded], { diffComments: [edited] })).toEqual([expected])
  })

  it('keep the replies of an imported comment and of one with a position', () => {
    const anchored: DiffComment = {
      ...threaded,
      selectedText: 'Plan',
      markdownAnchor: { digest: 'a'.repeat(64), length: 4 },
      markdownImport: { version: '2026-12-01T00:00:00.000Z', fingerprint: 'f' }
    }
    const before = asOldClient(anchored)
    const [note] = applyDiffCommentWrite([anchored], {
      diffComments: [{ ...before, body: 'New', sentAt: undefined }],
      diffCommentsBase: [before]
    })!
    expect(note.body).toBe('New')
    expect(note.markdownImport?.detached).toBe(true)
    expect(note.replies).toEqual([agentReply])
    expect(note.resolved).toEqual({ at: 7, by: 'Claude' })
  })

  it('cannot add, change or remove a thread', () => {
    const forged = { ...threaded, replies: [userReply], resolved: undefined, sentTo: 'Codex' }
    for (const diffCommentsBase of [undefined, [threaded]]) {
      expect(
        applyDiffCommentWrite([threaded], { diffComments: [forged], diffCommentsBase })
      ).toEqual([threaded])
      expect(
        applyDiffCommentWrite([plain], {
          diffComments: [{ ...plain, replies: [userReply] }],
          diffCommentsBase: diffCommentsBase && [plain]
        })
      ).toEqual([plain])
    }
  })

  it('leave a note that was answered or resolved when they remove what they sent', () => {
    const resolved: DiffComment = { ...plain, id: 'n2', resolved: { at: 7 } }
    const untouched: DiffComment = { ...plain, id: 'n3' }
    expect(
      applyDiffCommentWrite([threaded, resolved, untouched], {
        deliveredDiffCommentSnapshots: [threaded, resolved, untouched].map(asOldClient)
      })
    ).toEqual([threaded, resolved])
  })

  it('without a base, cannot drop an answered note they never read, but a deletion with a base stands', () => {
    expect(applyDiffCommentWrite([threaded, { ...plain, id: 'n3' }], { diffComments: [] })).toEqual(
      [threaded]
    )
    expect(
      applyDiffCommentWrite([threaded], { diffComments: [], diffCommentsBase: [threaded] })
    ).toEqual([])
  })
})

describe('steps on a thread', () => {
  const apply = (notes: DiffComment[], ...noteThreadChanges: NoteThreadChange[]): DiffComment[] =>
    applyDiffCommentWrite(notes, { noteThreadChanges })!

  it('keeps both replies written at once, and adds a repeated one once', () => {
    const fromAgent: NoteThreadChange = { type: 'reply', id: 'n1', reply: agentReply }
    const fromUser: NoteThreadChange = { type: 'reply', id: 'n1', reply: userReply }
    expect(apply(apply(apply([plain], fromAgent), fromUser), fromAgent)[0].replies).toEqual([
      agentReply,
      userReply
    ])
  })

  it('makes a sent note unsent again only when the user adds to it', () => {
    expect(apply([sent], { type: 'reply', id: 'n1', reply: agentReply })).toEqual([
      { ...sent, replies: [agentReply] }
    ])
    expect(apply([sent], { type: 'reply', id: 'n1', reply: userReply })).toEqual([
      { ...plain, replies: [userReply] }
    ])
  })

  it('marks as sent only what still reads as it was sent', () => {
    const notes = [plain, { ...plain, id: 'n2' }, { ...plain, id: 'n3' }]
    const now = [
      { ...plain, replies: [agentReply] },
      { ...plain, id: 'n2', body: 'Changed since' },
      { ...plain, id: 'n3', replies: [userReply] }
    ]
    expect(apply(now, { type: 'sent', notes, at: 8, to: 'Codex' })).toEqual([
      { ...now[0], sentAt: 8, sentTo: 'Codex' },
      now[1],
      now[2]
    ])
  })

  it('resolves once, reopens, and skips a note that is gone', () => {
    const resolve = (at: number): NoteThreadChange => ({
      type: 'resolve',
      ids: ['n1', 'gone'],
      resolution: { at }
    })
    expect(apply([plain], resolve(7), resolve(8))).toEqual([{ ...plain, resolved: { at: 7 } }])
    expect(apply([plain], resolve(7), { type: 'reopen', ids: ['gone', 'n1'] })).toEqual([plain])
    expect(apply([plain], { type: 'reply', id: 'gone', reply: userReply })).toEqual([plain])
  })
})

describe('what a host accepts', () => {
  const changes: NoteThreadChange[] = [
    { type: 'reply', id: 'n1', reply: userReply },
    { type: 'edit-reply', id: 'n1', replyId: 'r2', body: 'Better.', at: 9 },
    { type: 'remove-reply', id: 'n1', replyId: 'r1' },
    { type: 'resolve', ids: ['n1'], resolution: { at: 7, by: 'Claude' } },
    { type: 'reopen', ids: ['n1'] },
    {
      type: 'sent',
      notes: [
        { id: 'n1', filePath: 'plan.md', source: 'markdown', lineNumber: 3, body: 'Shorten this.' }
      ],
      at: 8,
      to: 'Claude'
    }
  ]

  it('keeps every field of a thread and of each step, for a repository and for a folder', () => {
    expect(DiffCommentSchema.parse(threaded)).toEqual(threaded)
    expect(
      WorktreeSet.parse({ worktree: 'id:repo::/work', noteThreadChanges: changes })
        .noteThreadChanges
    ).toEqual(changes)
    expect(
      FolderWorkspaceUpdate.parse({
        folderWorkspaceId: 'docs',
        updates: { noteThreadChanges: changes }
      }).updates.noteThreadChanges
    ).toEqual(changes)
  })

  it('refuses a reply that is blank or longer than 5000 characters', () => {
    const accepts = (body: string): boolean =>
      WorktreeSet.safeParse({
        worktree: 'id:repo::/work',
        noteThreadChanges: [{ type: 'reply', id: 'n1', reply: { ...userReply, body } }]
      }).success
    expect(accepts('x'.repeat(5000))).toBe(true)
    expect(accepts('x'.repeat(5001))).toBe(false)
    expect(accepts('  \n')).toBe(false)
  })
})
