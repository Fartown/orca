import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import type { ArtifactShareCommentImportRuntime } from './artifact-share-note-workspace'
import { applyDiffCommentWrite } from '../../shared/file-review/diff-comment-mutation'
import type { NoteThreadChange } from '../../shared/markdown-reader/note-thread'
import { applyNoteThreadChanges } from '../../shared/markdown-reader/note-thread-changes'
import type { ArtifactShareThreadChange } from '../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import {
  DiffCommentDeliverySnapshotSchema,
  DiffCommentSchema
} from '../../shared/file-review/diff-comment-schema'
import { readShareNote } from '../../shared/markdown-reader/share-note'
import { mergeWorktreeMetaForWrite } from '../persistence/loading-store/worktree-metadata/worktree-meta-write-normalization'
import { deleteArtifactShareFileComments } from './artifact-share-owner-comments'
import {
  importArtifactShareComments,
  removeArtifactShareReviewNotes
} from './artifact-share-comment-import'
import {
  addArtifactShareComment,
  changeArtifactShareThread,
  deleteArtifactShareComments,
  editArtifactShareComment,
  readArtifactShareComments
} from './store/artifact-share-comments'

let root: string
let home: string
let ledgerPath: string
const workspace = '/work/orca-docs'

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'artifact-share-comment-import-'))
  home = join(root, 'share-home')
  ledgerPath = join(home, 'comment-imports', 'profile.json')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

/** One workspace whose owner merges note writes against their base, like the real store. */
function workspaceOwner(
  input: { hostId?: string; present?: boolean; directory?: string; folder?: boolean } = {}
) {
  const notes: DiffComment[] = []
  const state = { notes, present: input.present ?? true }
  const worktree = () => ({
    id: input.folder ? 'folder:docs' : 'repo::/work/orca-docs',
    path: input.directory ?? workspace,
    hostId: input.hostId,
    diffComments: state.notes
  })
  const runtime: ArtifactShareCommentImportRuntime = {
    peekPublishedWorkspaceFileTarget: ({ absolutePath }) =>
      state.present && absolutePath.startsWith(worktree().path)
        ? { worktree: worktree(), executionHostId: input.hostId ?? 'local' }
        : null,
    listManagedWorktrees: async () => [],
    updateFolderWorkspace: async (_, updates) => {
      if (!input.folder) {
        return null
      }
      state.notes = applyDiffCommentWrite(state.notes, updates) ?? []
      return worktree()
    },
    showManagedWorktree: async () => worktree(),
    updateManagedWorktreeMeta: async (_selector, updates) => {
      state.notes = applyDiffCommentWrite(state.notes, updates) ?? []
    }
  }
  return { state, runtime }
}

function comment(body: string, startLine = 3, endLine = 3) {
  return addArtifactShareComment(
    home,
    { rootPath: workspace, relativePath: 'docs/plan.md' },
    { author: '张三', body, startLine, endLine, quote: 'Plan step' },
    new Date('2026-11-05T08:00:00Z')
  )
}

describe('reader comments becoming review notes', () => {
  it('adds each comment once, at its lines in the file, and never revives a note the user cleared', async () => {
    const owner = workspaceOwner()
    await comment('这里写错了', 2, 4)
    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: owner.runtime })
    ).resolves.toBe(1)
    expect(owner.state.notes).toEqual([
      expect.objectContaining({
        worktreeId: 'repo::/work/orca-docs',
        filePath: 'docs/plan.md',
        source: 'markdown',
        startLine: 2,
        lineNumber: 4,
        selectedText: 'Plan step',
        body: '张三 via share link: 这里写错了',
        createdAt: Date.parse('2026-11-05T08:00:00Z'),
        side: 'modified'
      })
    ])

    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: owner.runtime })
    ).resolves.toBe(0)
    // Sending notes to an agent deletes them; the comment must not come back as a note.
    owner.state.notes = []
    await comment('还有一处', 5, 5)
    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: owner.runtime })
    ).resolves.toBe(1)
    expect(owner.state.notes.map((note) => [note.body, note.startLine, note.lineNumber])).toEqual([
      ['张三 via share link: 还有一处', undefined, 5]
    ])
  })

  it('retains a delivered import across a missing first ledger without swallowing a new comment', async () => {
    const { runtime, state } = workspaceOwner()
    let meta = mergeWorktreeMetaForWrite(undefined, {})
    runtime.updateManagedWorktreeMeta = async (_, updates) => {
      meta = mergeWorktreeMetaForWrite(meta, updates)
      state.notes = meta.diffComments ?? []
      return meta
    }
    const sync = () => importArtifactShareComments({ home, ledgerPath, runtime })
    const first = await comment('original')
    await sync()
    await rm(ledgerPath)
    meta = mergeWorktreeMetaForWrite(meta, { deliveredDiffCommentSnapshots: state.notes })
    state.notes = meta.diffComments ?? []
    expect(state.notes).toEqual([])
    await editArtifactShareComment(
      home,
      { rootPath: workspace, relativePath: 'docs/plan.md' },
      {
        id: first.id,
        body: 'edited',
        now: new Date('2026-11-05T09:00:00Z')
      }
    )
    await comment('new')
    expect(await sync()).toBe(1)
    expect(state.notes.map((note) => note.body)).toEqual(['张三 via share link: new'])
    expect(await sync()).toBe(0)
  })

  it('leaves comments waiting while no workspace on this computer holds the file', async () => {
    const remote = workspaceOwner({ hostId: 'ssh:minizc' })
    await comment('等工作区打开')
    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: remote.runtime })
    ).resolves.toBe(0)
    expect(remote.state.notes).toEqual([])

    const closed = workspaceOwner({ present: false })
    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: closed.runtime })
    ).resolves.toBe(0)

    const opened = workspaceOwner()
    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: opened.runtime })
    ).resolves.toBe(1)
    expect(opened.state.notes.map((note) => note.body)).toEqual([
      '张三 via share link: 等工作区打开'
    ])
  })

  it("follows a reader's edit and delete only to notes nobody changed in Orca", async () => {
    const owner = workspaceOwner()
    const target = { rootPath: workspace, relativePath: 'docs/plan.md' }
    const kept = await comment('第一处')
    const changedInOrca = await comment('第二处')
    await importArtifactShareComments({ home, ledgerPath, runtime: owner.runtime })
    const noteBody = (id: string) =>
      owner.state.notes.find((note) => note.id === `share-comment-${id}`)?.body
    owner.state.notes = owner.state.notes.map((note) =>
      note.id === `share-comment-${changedInOrca.id}` ? { ...note, body: '我在 Orca 里改过' } : note
    )

    const later = new Date('2026-11-05T09:00:00Z')
    for (const created of [kept, changedInOrca]) {
      await editArtifactShareComment(home, target, { id: created.id, body: '读者改了', now: later })
    }
    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: owner.runtime })
    ).resolves.toBe(1)
    expect(noteBody(kept.id)).toBe('张三 via share link: 读者改了')
    expect(noteBody(changedInOrca.id)).toBe('我在 Orca 里改过')

    await deleteArtifactShareComments(home, target, new Set([kept.id, changedInOrca.id]))
    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: owner.runtime })
    ).resolves.toBe(1)
    expect(owner.state.notes.map((note) => note.body)).toEqual(['我在 Orca 里改过'])
    await expect(
      importArtifactShareComments({ home, ledgerPath, runtime: owner.runtime })
    ).resolves.toBe(0)
  })

  it('keeps the replies and resolution of a note through a reader’s edit and delete', async () => {
    const { runtime, state } = workspaceOwner()
    const target = { rootPath: workspace, relativePath: 'docs/plan.md' }
    const created = await comment('第一处')
    await importArtifactShareComments({ home, ledgerPath, runtime })
    expect(readShareNote(state.notes[0]!)).toMatchObject({ reader: '张三', text: '第一处' })
    const thread = {
      replies: [{ id: 'r1', body: 'Done.', author: 'Claude', createdAt: 5 }],
      resolved: { at: 6, by: 'Claude' }
    }
    state.notes = [{ ...state.notes[0]!, ...thread, sentAt: 4, sentTo: 'Claude' }]
    const now = new Date('2026-11-05T09:00:00Z')
    await editArtifactShareComment(home, target, { id: created.id, body: '读者改了', now })
    expect(await importArtifactShareComments({ home, ledgerPath, runtime })).toBe(1)
    expect(state.notes).toEqual([
      expect.objectContaining({ ...thread, body: '张三 via share link: 读者改了' })
    ])
    expect(state.notes[0]).not.toHaveProperty('sentAt')
    expect(state.notes[0]).not.toHaveProperty('sentTo')

    await deleteArtifactShareComments(home, target, 'all')
    expect(await importArtifactShareComments({ home, ledgerPath, runtime })).toBe(0)
    expect(state.notes[0]).toMatchObject(thread)
  })

  it('brings answers and the state to the other side, whichever side they were made on', async () => {
    const { runtime, state } = workspaceOwner()
    const target = { rootPath: workspace, relativePath: 'docs/plan.md' }
    const { id } = await comment('第一处')
    const sync = () =>
      importArtifactShareComments({ home, ledgerPath, runtime, changedNotes: 'all' })
    const inOrca = (change: NoteThreadChange) => {
      state.notes = applyNoteThreadChanges(state.notes, [change])
    }
    const onPage = (change: ArtifactShareThreadChange, at = '2026-11-05T09:00:00Z') =>
      changeArtifactShareThread(home, target, { ids: [id], change, now: new Date(at) })
    const page = async () => (await readArtifactShareComments(home, target))[0]!
    const orca = () => state.notes[0]!
    const mine = 'a'.repeat(32)
    await sync()

    // Both at once: neither is lost, and the page learns no names.
    await onPage({ type: 'reply', replyId: mine, body: '读者说' })
    inOrca({
      type: 'reply',
      id: orca().id,
      reply: {
        id: 'r1',
        body: 'Done.',
        author: 'Claude',
        createdAt: Date.parse('2026-11-05T10:00Z')
      }
    })
    await sync()
    expect(orca().replies).toEqual([
      expect.objectContaining({ id: 'r1', author: 'Claude' }),
      expect.objectContaining({ id: mine, body: '读者说', fromReader: true })
    ])
    expect((await page()).replies).toEqual([
      { id: mine, body: '读者说', createdAt: '2026-11-05T09:00:00.000Z', fromReader: true },
      { id: 'r1', body: 'Done.', createdAt: '2026-11-05T10:00:00.000Z' }
    ])

    // A reader changes only what readers wrote.
    expect(await onPage({ type: 'edit-reply', replyId: 'r1', body: 'x' })).toEqual([])
    expect(await onPage({ type: 'remove-reply', replyId: 'r1' })).toEqual([])
    await onPage({ type: 'edit-reply', replyId: mine, body: '改了' })
    await onPage({ type: 'resolve' })
    await sync()
    expect(orca().replies?.find((reply) => reply.id === mine)?.body).toBe('改了')
    expect(orca().resolved).toMatchObject({ fromReader: true })

    // The side that moved the state wins, also when the other still has the old one.
    inOrca({ type: 'reopen', ids: [orca().id] })
    await sync()
    expect((await page()).resolvedAt).toBeUndefined()
    await sync()
    expect(orca().resolved).toBeUndefined()

    inOrca({ type: 'remove-reply', id: orca().id, replyId: mine })
    await sync()
    expect((await page()).replies?.map((reply) => reply.id)).toEqual(['r1'])
    const settled = [state.notes, await page()]
    await sync()
    expect([state.notes, await page()]).toEqual(settled)
  })

  it('removes a note that only readers answered once its comment is deleted', async () => {
    const { runtime, state } = workspaceOwner()
    const target = { rootPath: workspace, relativePath: 'docs/plan.md' }
    const { id } = await comment('第一处')
    const change = { type: 'reply', replyId: 'b'.repeat(32), body: '补充' } as const
    await changeArtifactShareThread(home, target, {
      ids: [id],
      change,
      now: new Date('2026-12-25T08:00:00.000Z')
    })
    await importArtifactShareComments({ home, ledgerPath, runtime })
    expect(state.notes[0]?.replies).toHaveLength(1)
    await deleteArtifactShareComments(home, target, 'all')
    await importArtifactShareComments({ home, ledgerPath, runtime })
    expect(state.notes).toEqual([])
  })
})

async function htmlFixture(folder = false) {
  const directory = await realpath(root)
  const target = { rootPath: directory, relativePath: 'report.html' }
  const sourcePath = join(directory, target.relativePath)
  await writeFile(sourcePath, '<p>Annual</p>')
  const { state, runtime } = workspaceOwner({ folder, directory })
  const now = new Date('2026-12-24T00:00:00Z')
  const point = { path: [0], tag: 'p', offset: 0 }
  return {
    state,
    runtime,
    target,
    add: (body: string) =>
      addArtifactShareComment(
        home,
        target,
        {
          body,
          startLine: 1,
          endLine: 1,
          quote: 'Annual',
          anchorContext: {
            offset: 0,
            html: {
              version: 2,
              digest: 'a'.repeat(64),
              repeated: false,
              length: 6,
              start: point,
              end: { ...point, offset: 6 }
            }
          }
        },
        now
      ),
    edit: (id: string, body: string) => editArtifactShareComment(home, target, { id, body, now }),
    sync: () => importArtifactShareComments({ home, ledgerPath, runtime }),
    remove: (id?: string) =>
      deleteArtifactShareFileComments(
        home,
        { sourcePath, ...(id ? { commentIds: [id] } : { all: true }) },
        (file, ids) => removeArtifactShareReviewNotes(runtime, file, ids)
      )
  }
}

describe('HTML reader comments and private copies', () => {
  it('follows reader edits and deletes only while the complete imported copy is untouched', async () => {
    const { state, add, edit, sync, target } = await htmlFixture()
    const comments = await Promise.all(['a', 'b', 'c', 'd'].map(add))
    expect(await sync()).toBe(4)
    const original = state.notes.map((note) => DiffCommentSchema.parse(note))
    expect(original[0]?.htmlAnchor?.html?.end.offset).toBe(6)
    state.notes = [
      { ...original[0]!, sentAt: 42 },
      { ...original[1]!, body: 'my changes' },
      { ...original[2]!, htmlAnchor: { ...original[2]!.htmlAnchor, offset: 10 } }
    ]
    for (const comment of comments) {
      await edit(comment.id, 'updated')
    }
    expect(await sync()).toBe(1)
    expect(state.notes.map((note) => note.body)).toEqual([
      'Via share link: updated',
      'my changes',
      original[2]!.body
    ])
    expect(state.notes[0]?.sentAt).toBeUndefined()
    expect(state.notes[2]?.htmlAnchor?.offset).toBe(10)
    await deleteArtifactShareComments(home, target, 'all')
    expect(await sync()).toBe(1)
    expect(state.notes.map((note) => note.body)).toEqual(['my changes', original[2]!.body])
    expect(await sync()).toBe(0)
  })

  it('keeps private and unproven legacy copies across individual and bulk CLI deletion in folders', async () => {
    const { add, state, remove, sync } = await htmlFixture(true)
    const first = await add('first')
    await add('second')
    await add('old')
    await add('changed')
    await sync()
    state.notes = state.notes.map((note, i) => {
      if (i === 2) {
        return { ...note, htmlImport: undefined }
      }
      return i === 0 || i === 3 ? { ...note, body: 'private' } : note
    })
    await expect(remove(first.id)).resolves.toEqual({ deletedComments: 1, removedNotes: 0 })
    await expect(remove()).resolves.toEqual({ deletedComments: 3, removedNotes: 1 })
    expect(await sync()).toBe(0)
    expect(state.notes.map((note) => note.body)).toEqual([
      'private',
      'Via share link: old',
      'private'
    ])
  })

  it('rechecks the scanned file under lock and recovers a missing ledger from the saved note', async () => {
    const { runtime, state, target, add, sync, edit } = await htmlFixture()
    const first = await add('first')
    const other = await add('other')
    runtime.listManagedWorktrees = async () => {
      runtime.listManagedWorktrees = async () => []
      await deleteArtifactShareComments(home, target, new Set([first.id]))
      await edit(other.id, 'new')
      return []
    }
    const changes = await Promise.all([sync(), sync()])
    expect(changes.sort()).toEqual([0, 1])
    expect(state.notes.map((note) => note.body)).toEqual(['Via share link: new'])
    await rm(ledgerPath)
    await edit(other.id, 'newer')
    expect(await sync()).toBe(1)
    expect(state.notes.map((note) => note.body)).toEqual(['Via share link: newer'])
  })

  it('a concurrent edit wins over CLI removal and a stale delivery receipt or unversioned list', async () => {
    const { runtime, state, add, sync, remove } = await htmlFixture()
    const first = await add('first')
    await sync()
    const original = state.notes[0]!
    const delivered = DiffCommentDeliverySnapshotSchema.parse(original)
    const moved = { ...original, htmlAnchor: { ...original.htmlAnchor, offset: 2 } }
    const save = runtime.updateManagedWorktreeMeta
    runtime.updateManagedWorktreeMeta = async (...args) => {
      state.notes = [moved]
      return save(...args)
    }
    await expect(remove(first.id)).resolves.toEqual({ deletedComments: 1, removedNotes: 0 })
    expect(await sync()).toBe(0)
    expect(state.notes).toEqual([moved])
    expect(
      applyDiffCommentWrite(state.notes, { deliveredDiffCommentSnapshots: [delivered] })
    ).toEqual([moved])
    expect(applyDiffCommentWrite(state.notes, { diffComments: [] })).toEqual([moved])
    expect(
      applyDiffCommentWrite([original], { deliveredDiffCommentSnapshots: [delivered] })
    ).toEqual([])
  })
})
