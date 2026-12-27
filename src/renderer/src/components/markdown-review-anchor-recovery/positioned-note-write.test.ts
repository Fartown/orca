import { afterEach, beforeEach, expect, it } from 'vitest'
import { setLocalRuntimeCapabilitiesForTests } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import {
  createStore,
  createFolderStore,
  FOLDER_OWNER,
  host,
  note,
  OWNER,
  shown
} from '@/store/slices/diff-comments/diff-comment-host.test-fixture'
import { applyDiffCommentWrite } from '../../../../shared/file-review/diff-comment-mutation'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { REVIEW_NOTE_POSITIONS_RUNTIME_CAPABILITY } from '../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'

const md: DiffComment = {
  ...note('md'),
  filePath: 'summary.md',
  source: 'markdown',
  selectedText: 'Original',
  markdownAnchor: { digest: 'a'.repeat(64), length: 8 }
}
const html: DiffComment = {
  ...note('html'),
  filePath: 'summary.html',
  source: 'markdown',
  selectedText: 'Original',
  htmlAnchor: { prefix: 'First' }
}
const target = {
  lineNumber: 2,
  selectedText: 'New',
  markdownAnchor: { digest: 'b'.repeat(64), length: 3 }
}

beforeEach(() => {
  setLocalRuntimeCapabilitiesForTests([REVIEW_NOTE_POSITIONS_RUNTIME_CAPABILITY])
})
afterEach(() => {
  host.gate = null
  host.dropNextAck = false
  setLocalRuntimeCapabilitiesForTests(null)
})

it('keeps private positions through legacy replacements and still accepts new notes', () => {
  const old = [md, html]
  const stripped = old.map((n) => ({ ...n, markdownAnchor: undefined, htmlAnchor: undefined }))
  expect(applyDiffCommentWrite(old, { diffComments: [...stripped, note('extra')] })).toEqual([
    note('extra'),
    md,
    html
  ])
  expect(applyDiffCommentWrite(old, { diffComments: [] })).toEqual(old)
  expect(applyDiffCommentWrite(old, { diffComments: [], diffCommentsBase: stripped })).toEqual(old)
  expect(applyDiffCommentWrite(old, { diffComments: [], diffCommentsBase: old })).toEqual([])
})

it('sends no add or move to a host that would erase the first quote', async () => {
  const legacy = { ...md, markdownAnchor: undefined }
  const state = createStore([legacy]).getState()
  setLocalRuntimeCapabilitiesForTests([])
  let sent = false
  host.gate = async () => {
    sent = true
  }
  expect(await state.moveMarkdownNote(OWNER, legacy, target)).toBe(false)
  expect(await state.addDiffComment(OWNER, html, 'new-html')).toBeNull()
  expect(await state.addDiffComment(OWNER, md, 'new-md')).toBeNull()
  expect(sent).toBe(false)
  expect(host.notes).toEqual([legacy])
})

it.each([md, html])(
  'rejects stale edit and delete and shows the host revision of $id',
  async (original) => {
    const newer = { ...original, updatedAt: 2, body: 'Host edit' }
    const store = createStore([original])
    host.notes = [newer]
    expect(await store.getState().updateDiffComment(OWNER, original.id, 'Stale')).toBe(false)
    expect(shown(store)).toEqual([newer])
    const stale = createStore([original])
    host.notes = [newer]
    expect(await stale.getState().deleteDiffCommentsByIds(OWNER, [original.id])).toBe(false)
    expect(shown(stale)).toEqual([newer])
    expect(host.notes).toEqual([newer])
  }
)

it('reconciles a folder move conflict and keeps the first quote across successful changes', async () => {
  const original = { ...md, worktreeId: FOLDER_OWNER.worktreeId }
  const store = createFolderStore([original])
  const newer = { ...original, updatedAt: 2, body: 'Host edit' }
  host.notes = [newer]
  expect(await store.getState().moveMarkdownNote(FOLDER_OWNER, original, target)).toBe(false)
  expect(store.getState().folderWorkspaces[0].diffComments).toEqual([newer])
  expect(await store.getState().moveMarkdownNote(FOLDER_OWNER, newer, target)).toBe(true)
  expect(host.notes[0].markdownAnchor?.original).toEqual({
    startLine: 1,
    endLine: 1,
    quote: 'Original'
  })
  expect(host.notes[0].body).toBe('Host edit')
})

it('does not report a stale HTML move as saved', async () => {
  const store = createStore([html])
  const newer = { ...html, htmlAnchor: { prefix: 'Remote' } }
  host.notes = [newer]
  expect(
    await store.getState().updateDiffComment(OWNER, html.id, 'Mine', {
      selectedText: 'New',
      lineNumber: 2,
      htmlAnchor: { prefix: 'Local' }
    })
  ).toBe(false)
  expect(shown(store)).toEqual([newer])
  expect(host.notes).toEqual([newer])
})

it.each([md, html])(
  'replays an unacknowledged $id add by id without duplicating it',
  async (original) => {
    const store = createStore([])
    host.dropNextAck = true
    const add = () => store.getState().addDiffComment(OWNER, original, 'draft')
    expect(await add()).toBeNull()
    expect(host.notes).toHaveLength(1)
    expect(shown(store)).toEqual([])
    expect(await add()).toEqual(host.notes[0])
    expect(shown(store)).toEqual(host.notes)
    expect(host.notes).toHaveLength(1)
    expect(await store.getState().deleteDiffCommentsByIds(OWNER, ['draft'])).toBe(true)
    expect(host.notes).toEqual([])
  }
)

it.each([md, html])(
  'does not rebase a pending $id draft onto a push during selection verification',
  async (before) => {
    const pushed = { ...before, body: 'Other client move', updatedAt: 2 }
    const store = createStore([pushed])
    const { updateDiffComment, moveMarkdownNote, deleteDiffCommentsByIds } = store.getState()
    expect(await updateDiffComment(OWNER, before.id, 'My draft', undefined, before)).toBe(false)
    const moved = before.htmlAnchor
      ? await updateDiffComment(
          OWNER,
          before.id,
          before.body,
          {
            htmlAnchor: { prefix: 'New location' },
            lineNumber: 2,
            selectedText: 'New'
          },
          before
        )
      : await moveMarkdownNote(OWNER, before, target)
    expect(moved).toBe(false)
    expect(await deleteDiffCommentsByIds(OWNER, [before.id], [before])).toBe(false)
    expect(host.notes).toEqual([pushed])
    expect(shown(store)).toEqual([pushed])
    expect(await updateDiffComment(OWNER, before.id, 'Fresh edit', undefined, pushed)).toBe(true)
    expect(host.notes[0].body).toBe('Fresh edit')
    expect(await deleteDiffCommentsByIds(OWNER, [before.id], shown(store))).toBe(true)
    expect(host.notes).toEqual([])
  }
)
