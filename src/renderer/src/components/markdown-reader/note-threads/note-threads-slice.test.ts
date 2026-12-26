import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLocalRuntimeCapabilitiesForTests } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import {
  createFolderStore,
  createStore,
  FOLDER_KEY,
  FOLDER_OWNER,
  host,
  note,
  OWNER,
  shown
} from '@/store/slices/diff-comments/diff-comment-host.test-fixture'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import type { NoteReply } from '../../../../../shared/markdown-reader/note-thread'
import { REVIEW_NOTE_THREADS_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'

const md: DiffComment = { ...note('md'), filePath: 'plan.md', source: 'markdown' }
const reply = (id: string, author?: string): NoteReply => ({
  id,
  body: `Reply ${id}`,
  createdAt: 2,
  ...(author && { author })
})

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  setLocalRuntimeCapabilitiesForTests([REVIEW_NOTE_THREADS_RUNTIME_CAPABILITY])
})
afterEach(() => {
  host.gate = null
  setLocalRuntimeCapabilitiesForTests(null)
  vi.restoreAllMocks()
})

it('takes back only the reply that was not saved, and keeps what the host already had', async () => {
  const store = createStore([{ ...md, sentAt: 5, sentTo: 'Claude' }])
  // Another client's reply this window has not heard about.
  host.notes = [{ ...host.notes[0], replies: [reply('theirs', 'Claude')] }]
  host.gate = async (updates) => {
    const [change] = updates.noteThreadChanges ?? []
    if (change?.type === 'reply' && change.reply.id === 'lost') {
      throw new Error('Out of contact')
    }
  }
  const { changeNoteThread } = store.getState()
  const lost = changeNoteThread(OWNER, { type: 'reply', id: 'md', reply: reply('lost') })
  const kept = changeNoteThread(OWNER, { type: 'reply', id: 'md', reply: reply('kept') })
  expect(shown(store)[0].replies?.map((one) => one.id)).toEqual(['lost', 'kept'])
  expect(await Promise.all([lost, kept])).toEqual([false, true])
  expect(shown(store)).toEqual([{ ...md, replies: [reply('theirs', 'Claude'), reply('kept')] }])
  expect(host.notes).toEqual(shown(store))
})

it('puts a sent mark back when the reply that cleared it fails', async () => {
  const sent = { ...md, sentAt: 5, sentTo: 'Claude' }
  const store = createFolderStore([sent])
  host.gate = async () => {
    throw new Error('Out of contact')
  }
  expect(
    await store.getState().changeNoteThread(FOLDER_OWNER, {
      type: 'reply',
      id: 'md',
      reply: reply('lost')
    })
  ).toBe(false)
  expect(store.getState().getDiffComments(FOLDER_KEY)).toEqual([sent])
})

it('marks as sent only the notes that still read as they were sent', async () => {
  const other = { ...md, id: 'other' }
  const store = createStore([md, other])
  host.notes = [md, { ...other, body: 'Edited on the phone' }]
  expect(await store.getState().markMarkdownNotesSent(OWNER, [md, other], 'Codex')).toBe(true)
  expect(host.notes[0]).toMatchObject({ sentAt: expect.any(Number), sentTo: 'Codex' })
  expect(host.notes[1]).toEqual({ ...other, body: 'Edited on the phone' })
})

it('sends no reply to a host that would drop it, but still records there what was sent', async () => {
  const store = createStore([md])
  setLocalRuntimeCapabilitiesForTests([])
  const writes: object[] = []
  host.gate = async (updates) => {
    writes.push(updates)
  }
  const state = store.getState()
  expect(
    await state.changeNoteThread(OWNER, { type: 'resolve', ids: ['md'], resolution: { at: 3 } })
  ).toBe(false)
  expect(writes).toEqual([])
  expect(shown(store)).toEqual([md])
  expect(await state.markMarkdownNotesSent(OWNER, [md], 'Codex')).toBe(true)
  expect(host.notes[0].sentAt).toEqual(expect.any(Number))
  expect(host.notes[0]).not.toHaveProperty('sentTo')
})
