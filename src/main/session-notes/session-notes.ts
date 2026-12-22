import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import {
  SessionNoteList,
  type SessionNote,
  type SessionNotesRequest,
  type SessionNotesResult
} from '../../shared/session-notes/contract'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'

async function readNotes(path: string): Promise<SessionNote[]> {
  try {
    return SessionNoteList.parse(JSON.parse(await readFile(path, 'utf8')))
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return []
    }
    throw error
  }
}

export async function runSessionNotes(
  directory: string,
  request: SessionNotesRequest
): Promise<SessionNotesResult> {
  const { sessionId } = request
  if (!isOrcaSessionId(sessionId)) {
    throw new Error('Invalid Orca session ID.')
  }
  const path = join(directory, `${sessionId}.json`)

  async function apply(): Promise<SessionNotesResult> {
    const notes = await readNotes(path)
    if (request.op === 'list') {
      return { sessionId, notes }
    }
    let note: SessionNote
    if (request.op === 'add') {
      note = { id: randomUUID(), text: request.text, createdAt: Date.now() }
      notes.unshift(note)
    } else {
      const index = notes.findIndex((entry) => entry.id === request.id)
      if (index === -1) {
        throw new Error('No such note in this session.')
      }
      note = notes[index]
      if (request.op === 'get') {
        return { sessionId, notes: [note] }
      }
      if (request.op === 'update') {
        note.text = request.text
      } else {
        notes.splice(index, 1)
      }
    }
    await writeFileDurable(durableWriteTempPath(path), path, JSON.stringify(notes), 0o600)
    return { sessionId, notes: [note] }
  }

  return request.op === 'list' || request.op === 'get'
    ? apply()
    : withFileTransactionLock(path, apply)
}
