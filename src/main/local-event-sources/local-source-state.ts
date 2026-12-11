// What local event sources keep on disk: where each provider's polls left off, and the posts a
// turn owes a provider's thread until the provider took them. It sits beside this runtime's own
// data and belongs to no Orca account: signing out clears none of it.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import * as z from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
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

const empty = (): LocalSourceState => ({ cursors: {}, posts: [] })

/**
 * The state file held in memory: read once, then every change is written behind it, one write at a
 * time. The main process never waits on the disk for it; `saved` is what a caller awaits before it
 * acts on a change that must outlive a quit.
 */
export class LocalSourceStateFile {
  private state: LocalSourceState = empty()
  private writing: Promise<void> = Promise.resolve()

  constructor(private readonly path = localSourceStatePath()) {}

  async load(): Promise<void> {
    try {
      const parsed = StateSchema.safeParse(JSON.parse(await readFile(this.path, 'utf-8')))
      if (parsed.success) {
        this.state = parsed.data
      }
    } catch {
      // Nothing saved yet, or unreadable: providers read from now and nothing is owed.
    }
  }

  read(): LocalSourceState {
    return this.state
  }

  update(change: (state: LocalSourceState) => void): void {
    change(this.state)
    const text = `${JSON.stringify(this.state)}\n`
    this.writing = this.writing
      .then(async () => {
        await mkdir(dirname(this.path), { recursive: true })
        // Written beside it and renamed over it: a quit mid-write leaves the last whole file.
        await writeFile(`${this.path}.tmp`, text, 'utf-8')
        await rename(`${this.path}.tmp`, this.path)
      })
      .catch((error: unknown) => console.warn('[local-sources] could not save state', error))
  }

  /** Settles once every change so far is on disk (or failed to be, which is logged). */
  saved(): Promise<void> {
    return this.writing
  }
}
