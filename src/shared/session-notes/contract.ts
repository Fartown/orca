import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const SESSION_NOTE_MAX_LENGTH = 16_384

export const SessionNotesRequest = lazyZodSchema(() => {
  const sessionId = z.string().trim().min(1).max(256)
  const id = z.string().trim().min(1).max(64)
  const text = z.string().trim().min(1).max(SESSION_NOTE_MAX_LENGTH)
  return z.discriminatedUnion('op', [
    z.object({ sessionId, op: z.literal('list') }),
    z.object({ sessionId, op: z.literal('get'), id }),
    z.object({ sessionId, op: z.literal('add'), text }),
    z.object({ sessionId, op: z.literal('update'), id, text }),
    z.object({ sessionId, op: z.literal('delete'), id })
  ])
})

export type SessionNotesRequest = z.infer<typeof SessionNotesRequest>
export const SessionNoteList = lazyZodSchema(() =>
  z.array(z.object({ id: z.string(), text: z.string(), createdAt: z.number() }))
)
export type SessionNote = z.infer<typeof SessionNoteList>[number]
export type SessionNotesResult = { sessionId: string; notes: SessionNote[] }
