import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runSessionNotes } from './session-notes'

it('keeps concurrent saves and scopes later changes to the owning session', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-notes-'))
  try {
    const sessionId = 'first_session'
    const texts = ['验收\nhttps://example.org/preview', '合并请求']
    const [first] = await Promise.all(
      texts.map((text) => runSessionNotes(dir, { op: 'add', sessionId, text }))
    )
    const id = first.notes[0].id
    for (const op of ['get', 'update', 'delete'] as const) {
      await expect(
        runSessionNotes(dir, { op, sessionId: 'second_session', id, text: 'overwrite' })
      ).rejects.toThrow('No such note')
    }
    const { notes } = await runSessionNotes(dir, { op: 'list', sessionId })
    expect(notes.map((note) => note.text).sort()).toEqual([
      '合并请求',
      '验收\nhttps://example.org/preview'
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
