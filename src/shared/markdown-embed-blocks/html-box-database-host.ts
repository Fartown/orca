import { runKeyedSerializedOperation } from '../concurrency/keyed-serialized-operations'
import {
  browserDatabases,
  readHtmlBoxDatabaseChange,
  type HtmlBoxDatabaseChange,
  type HtmlBoxKeptDatabase
} from './html-box-databases'
import type { HtmlBoxGuestMessage, HtmlBoxHostMessage } from './html-box-messages'

/** What a page has of a database, as far as it was told; version 0 for one there is not. */
type Copy = { version: number; revision?: string | null }

type Page = {
  post: (message: HtmlBoxHostMessage) => void
  holds: Map<string, Copy>
}

const pages = new Set<Page>()
/** One thing at a time for each database, so all its pages hear of changes in the order they were kept. */
const queues = new Map<string, Promise<void>>()

const nameOf = (error: unknown): string =>
  error instanceof DOMException ? error.name : 'UnknownError'

const copyOf = (kept: HtmlBoxKeptDatabase | null): Copy =>
  kept ? { version: kept.version, revision: kept.revision } : { version: 0, revision: null }

/** Everything in a database, as a change that puts it into a copy of another state. */
const wholeOf = (
  name: string,
  { version, stores }: HtmlBoxKeptDatabase
): HtmlBoxDatabaseChange => ({
  name,
  from: version,
  version,
  stores: stores.map(({ name, keyPath, autoIncrement, lastKey, indexes }) => ({
    name,
    keyPath,
    autoIncrement,
    lastKey,
    indexes
  })),
  changes: stores.map(({ name: store, records }) => ({
    store,
    cleared: true,
    puts: records,
    deletes: []
  }))
})

export type HtmlBoxDatabaseHost = {
  receive: (message: HtmlBoxGuestMessage) => void
  close: () => void
}

/**
 * The app's end of the databases of one page, from its start until it is gone or starts over; `tell`
 * speaks to it.
 */
export function hostHtmlBoxDatabases(
  tell: (message: HtmlBoxHostMessage) => void,
  databases = browserDatabases
): HtmlBoxDatabaseHost {
  let closed = false
  const post = (message: HtmlBoxHostMessage): void => {
    if (!closed) {
      tell(message)
    }
  }
  const page: Page = { post, holds: new Map() }
  /** Databases this page alone may write to for now -> lets the pages that wait for it go on. */
  const turns = new Map<string, () => void>()
  pages.add(page)

  const inTurn = (name: string, run: () => Promise<void>): void => {
    void runKeyedSerializedOperation(queues, name, async () => {
      if (!closed) {
        await run()
      }
    })
  }
  const answer = (id: number, error: string | null, isTurn = false): void =>
    post({ kind: 'database', id, kept: null, isTurn, error })
  const gone = (to: Page, name: string, version: number | null): void => {
    to.holds.delete(name)
    to.post({ kind: 'database-gone', name, version })
  }
  const others = (name: string): Page[] =>
    Array.from(pages).filter((other) => other !== page && other.holds.has(name))
  const holdTurn = async (name: string): Promise<void> => {
    if (!closed) {
      await new Promise<void>((resolve) => turns.set(name, resolve))
    }
  }
  const takeTurn = (name: string): (() => void) | undefined => {
    const end = turns.get(name)
    turns.delete(name)
    return end
  }

  /** Other windows write to the same databases and say nothing of it here. */
  const freshen = async (of: Page, name: string): Promise<void> => {
    const copy = of.holds.get(name)
    if (!copy || !databases.revision || (await databases.revision(name)) === copy.revision) {
      return
    }
    const kept = await databases.read(name)
    if (kept?.version === copy.version) {
      of.holds.set(name, copyOf(kept))
      of.post({ kind: 'database-changed', change: wholeOf(name, kept) })
    } else {
      gone(of, name, kept?.version ?? null)
    }
  }
  const read = async (id: number, name: string, version: number | null): Promise<void> => {
    let isTurn = false
    try {
      const kept = await databases.read(name)
      page.holds.set(name, copyOf(kept))
      // Until an upgrade is done there is no telling what the next page would get.
      isTurn = version !== 0 && (kept === null || (version !== null && version > kept.version))
      post({ kind: 'database', id, kept, isTurn, error: null })
    } catch (error) {
      answer(id, nameOf(error))
    }
    if (isTurn) {
      await holdTurn(name)
    }
  }
  const turn = async (id: number, name: string): Promise<void> => {
    try {
      await freshen(page, name)
    } catch (error) {
      answer(id, nameOf(error))
      return
    }
    answer(id, null, true)
    await holdTurn(name)
  }
  const save = async (id: number, change: HtmlBoxDatabaseChange): Promise<void> => {
    const { name, from } = change
    const madeTo = page.holds.get(name)?.revision
    try {
      const { kept, version, revision } = await databases.save(change, madeTo)
      answer(id, kept ? null : 'AbortError')
      if (!kept) {
        // Another window was first. The page has to go on from what that one left.
        await (version === from ? freshen(page, name) : gone(page, name, version || null))
        return
      }
      page.holds.set(name, { version, revision })
      for (const other of others(name)) {
        if (from !== version) {
          gone(other, name, version)
        } else if (other.holds.get(name)?.revision === madeTo) {
          other.holds.set(name, { version, revision })
          other.post({ kind: 'database-changed', change })
        } else {
          // It has yet to hear of what another window did before; its next turn tries again.
          await freshen(other, name).catch(() => undefined)
        }
      }
    } catch (error) {
      answer(id, nameOf(error))
    }
  }
  const remove = async (id: number, name: string): Promise<void> => {
    try {
      await databases.remove(name)
    } catch (error) {
      answer(id, nameOf(error))
      return
    }
    page.holds.set(name, copyOf(null))
    answer(id, null)
    others(name).forEach((other) => gone(other, name, null))
  }

  const close = (): void => {
    closed = true
    pages.delete(page)
    turns.forEach((end) => end())
    turns.clear()
  }

  return {
    receive(message) {
      if (message.kind === 'gone') {
        close()
      } else if (message.kind === 'database-read') {
        const { id, name, version } = message
        if (name === null) {
          databases.list().then(
            (kept) => post({ kind: 'database', id, kept, isTurn: false, error: null }),
            (error) => answer(id, nameOf(error))
          )
        } else {
          inTurn(name, () => read(id, name, version))
        }
      } else if (message.kind === 'database-turn') {
        inTurn(message.name, () => turn(message.id, message.name))
      } else if (message.kind === 'database-save') {
        const { id } = message
        const change = readHtmlBoxDatabaseChange(message.change)
        // Taken first: a page that starts over meanwhile must not let the next one in too early.
        const end = change && takeTurn(change.name)
        if (change && end) {
          void save(id, change).then(end)
        } else {
          answer(id, change ? 'AbortError' : 'DataError')
        }
      } else if (message.kind === 'database-let-go') {
        takeTurn(message.name)?.()
      } else if (message.kind === 'database-remove') {
        inTurn(message.name, () => remove(message.id, message.name))
      }
    },
    close
  }
}
