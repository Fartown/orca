import {
  listHtmlBoxDatabases,
  readHtmlBoxDatabase,
  readHtmlBoxDatabaseChange,
  removeHtmlBoxDatabase,
  saveHtmlBoxDatabase,
  type HtmlBoxDatabaseChange
} from './html-box-databases'
import type { HtmlBoxGuestMessage, HtmlBoxHostMessage } from './html-box-messages'

type Kept = Extract<HtmlBoxHostMessage, { kind: 'database' }>['kept']

type Page = {
  post: (message: HtmlBoxHostMessage) => void
  /** The databases it holds a copy of. */
  holds: Set<string>
}

const pages = new Set<Page>()
/** Database name -> settled when the last thing asked of it is done. */
const queues = new Map<string, Promise<void>>()

/** One thing at a time for each database, so all its pages hear of changes in the order they were kept. */
function inTurn(name: string, run: () => Promise<void>): void {
  queues.set(name, (queues.get(name) ?? Promise.resolve()).then(run))
}

const nameOf = (error: unknown): string =>
  error instanceof DOMException ? error.name : 'UnknownError'

export type HtmlBoxDatabaseHost = {
  receive: (message: HtmlBoxGuestMessage) => void
  /** The page is gone or starting over, and with it any upgrade it was at. */
  letGo: () => void
  close: () => void
}

/** The app's end of the databases of one page; `post` speaks to it. */
export function hostHtmlBoxDatabases(
  post: (message: HtmlBoxHostMessage) => void
): HtmlBoxDatabaseHost {
  const page: Page = { post, holds: new Set() }
  /** Databases this page is creating or upgrading -> lets the pages that wait for it go on. */
  const upgrading = new Map<string, () => void>()
  let closed = false
  pages.add(page)

  const answer = (id: number, error: string | null, kept: Kept = null): void =>
    post({ kind: 'database', id, kept, error })
  const gone = (to: Page, name: string, version: number | null): void => {
    to.holds.delete(name)
    to.post({ kind: 'database-gone', name, version })
  }
  const others = (name: string): Page[] =>
    Array.from(pages).filter((other) => other !== page && other.holds.has(name))

  const read = async (id: number, name: string, version: number | null): Promise<void> => {
    try {
      const kept = await readHtmlBoxDatabase(name)
      page.holds.add(name)
      answer(id, null, kept)
      const upgrades = kept === null || (version !== null && version > kept.version)
      if (upgrades && version !== 0 && !closed) {
        // Until it is done there is no telling what the next page would get.
        await new Promise<void>((resolve) => upgrading.set(name, resolve))
      }
    } catch (error) {
      answer(id, nameOf(error))
    }
  }
  const save = async (id: number, change: HtmlBoxDatabaseChange): Promise<void> => {
    const { name, from } = change
    try {
      const { kept, version } = await saveHtmlBoxDatabase(change)
      answer(id, kept ? null : 'AbortError')
      if (!kept) {
        gone(page, name, version || null)
      } else if (from === version) {
        others(name).forEach((other) => other.post({ kind: 'database-changed', change }))
      } else {
        others(name).forEach((other) => gone(other, name, version))
      }
    } catch (error) {
      answer(id, nameOf(error))
    }
  }
  const remove = async (name: string): Promise<void> => {
    await removeHtmlBoxDatabase(name).then(
      () => others(name).forEach((other) => gone(other, name, null)),
      () => undefined
    )
  }
  const finishUpgrade = (name: string): void => {
    upgrading.get(name)?.()
    upgrading.delete(name)
  }
  const letGo = (): void => Array.from(upgrading.keys()).forEach(finishUpgrade)

  return {
    receive(message) {
      if (message.kind === 'database-read') {
        const { id, name, version } = message
        if (name === null) {
          listHtmlBoxDatabases().then(
            (list) => answer(id, null, list),
            (error) => answer(id, nameOf(error))
          )
        } else {
          inTurn(name, () => read(id, name, version))
        }
      } else if (message.kind === 'database-save') {
        const { id } = message
        const change = readHtmlBoxDatabaseChange(message.change)
        if (!change) {
          answer(id, 'DataError')
        } else if (upgrading.has(change.name)) {
          void save(id, change).then(() => finishUpgrade(change.name))
        } else {
          inTurn(change.name, () => save(id, change))
        }
      } else if (message.kind === 'database-remove') {
        inTurn(message.name, () => remove(message.name))
      } else if (message.kind === 'database-let-go') {
        finishUpgrade(message.name)
      }
    },
    letGo,
    close() {
      closed = true
      pages.delete(page)
      letGo()
    }
  }
}
