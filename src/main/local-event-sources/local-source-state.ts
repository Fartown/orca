// What local event sources keep on disk: where each provider's polls left off, and the posts a
// turn owes a provider's thread until the provider took them. It sits beside this runtime's own
// data and belongs to no Orca account: signing out clears none of it.
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
import { getDataFile } from '../persistence/loading-store/user-data-path'

const NoteSchema = lazyZodSchema(() =>
  z.object({
    path: z.string(),
    line: z.number().int(),
    side: z.enum(['LEFT', 'RIGHT']),
    body: z.string()
  })
)

const PendingPostSchema = lazyZodSchema(() =>
  z.object({
    provider: z.string(),
    queuedAt: z.number(),
    post: z.object({
      thread: z.string(),
      postId: z.string(),
      kind: z.enum(['answer', 'result', 'reply', 'interrupted', 'failed']),
      text: z.string(),
      botName: z.string().optional(),
      notes: z.array(NoteSchema).optional()
    })
  })
)

const StateSchema = lazyZodSchema(() =>
  z.object({
    cursors: z.record(z.string(), z.string()).default({}),
    posts: z.array(PendingPostSchema).default([])
  })
)

export type LocalSourceState = z.infer<typeof StateSchema>
export type PendingLocalPost = LocalSourceState['posts'][number]

export const localSourceStatePath = () =>
  join(dirname(getDataFile()), 'orca-local-event-sources.json')

export function readLocalSourceState(path = localSourceStatePath()): LocalSourceState {
  try {
    const parsed = StateSchema.safeParse(JSON.parse(readFileSync(path, 'utf-8')))
    if (parsed.success) {
      return parsed.data
    }
  } catch {
    // Nothing saved yet, or unreadable: providers read from now and nothing is owed.
  }
  return { cursors: {}, posts: [] }
}

export function writeLocalSourceState(
  state: LocalSourceState,
  path = localSourceStatePath()
): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileAtomically(path, `${JSON.stringify(state)}\n`)
}
