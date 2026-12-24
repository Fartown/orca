import { runInThisContext } from 'node:vm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { hostHtmlBoxDatabases } from './html-box-database-host'
import { GUEST_DATABASES } from './html-box-guest/guest-databases'
import { PAGE_DATABASES_SCRIPT } from './html-box-guest/page-databases.generated'
import { readHtmlBoxGuestMessage, type HtmlBoxHostMessage } from './html-box-messages'

type Globals = {
  indexedDB: IDBFactory
  IDBKeyRange: unknown
  IDBObjectStore: { prototype: { getAll: () => void } }
}
type Line = { done: (kept: unknown) => void; fail: (error: DOMException) => void }
type Databases = {
  globals: Globals
  changed: (change: unknown) => void
  gone: (message: unknown) => void
}
type Guest = (
  send: (kind: string, fields: object) => void,
  define: () => void,
  window: object
) => { openDatabases: () => Databases; asked: Map<number, Line> }

const startGuest: Guest = runInThisContext(
  `(send, define, window) => {\n${GUEST_DATABASES}\nreturn { openDatabases, asked } }`
)

/** The app's own IndexedDB, for which a full disk can be played. */
let diskIsFull = false
const device: (app: object) => Databases = runInThisContext(
  `(() => { ${PAGE_DATABASES_SCRIPT}\nreturn pageDatabases.createPageDatabases })()`
)
const { globals: app } = device({
  read: async () => null,
  list: async () => [],
  save: async () => {
    if (diskIsFull) {
      throw new DOMException('', 'QuotaExceededError')
    }
  },
  remove: () => undefined,
  letGo: () => undefined
})

/** An html-box page and the app's end of it, with messages between them that take a while. */
function openPage(): { indexedDB: IDBFactory; hold: () => () => void } {
  let held: HtmlBoxHostMessage[] | null = null
  const receive = (message: HtmlBoxHostMessage): void => {
    if (message.kind === 'database') {
      const line = guest.asked.get(message.id)
      if (message.error) {
        line?.fail(new DOMException('', message.error))
      } else {
        line?.done(message.kept)
      }
    } else if (message.kind === 'database-changed') {
      guest.openDatabases().changed(message.change)
    } else if (message.kind === 'database-gone') {
      guest.openDatabases().gone(message)
    }
  }
  const host = hostHtmlBoxDatabases((message) => {
    const copy = structuredClone(message)
    setImmediate(() => (held ? held.push(copy) : receive(copy)))
  })
  const guest = startGuest(
    (kind, fields) => {
      const sent = structuredClone({ orcaHtmlBox: 'page', kind, ...fields })
      const message = readHtmlBoxGuestMessage(sent, 'page')
      setImmediate(() => message && host.receive(message))
    },
    () => undefined,
    globalThis
  )
  return {
    indexedDB: guest.openDatabases().globals.indexedDB,
    /** Keeps what the app says from the page until the function it gives back is called. */
    hold() {
      const waiting: HtmlBoxHostMessage[] = []
      held = waiting
      return () => {
        held = null
        waiting.forEach(receive)
      }
    }
  }
}

function settled<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function open(
  page: { indexedDB: IDBFactory },
  name: string,
  version: number,
  upgrade?: (database: IDBDatabase) => void
): Promise<IDBDatabase> {
  const request = page.indexedDB.open(name, version)
  request.onupgradeneeded = () => upgrade?.(request.result)
  return settled(request)
}

const createNotes = (database: IDBDatabase): void => {
  database.createObjectStore('notes')
}

function put(database: IDBDatabase, key: string, value: string): Promise<string> {
  const transaction = database.transaction('notes', 'readwrite')
  transaction.objectStore('notes').put(value, key)
  return new Promise((resolve) => {
    transaction.oncomplete = () => resolve('kept')
    transaction.onabort = () => resolve(transaction.error?.name ?? 'aborted')
  })
}

/** Lets every message between the pages and the app arrive. */
async function allThatCanHappen(): Promise<void> {
  for (let turn = 0; turn < 50; turn++) {
    await new Promise((resolve) => setImmediate(resolve))
  }
}

const allNotes = (database: IDBDatabase): Promise<unknown[]> =>
  settled(database.transaction('notes').objectStore('notes').getAll())

describe('the databases of html-box pages', () => {
  beforeAll(() => {
    vi.stubGlobal('indexedDB', app.indexedDB)
    vi.stubGlobal('IDBKeyRange', app.IDBKeyRange)
  })
  afterEach(() => {
    diskIsFull = false
    vi.restoreAllMocks()
  })

  it('keeps an upgraded database whole when a page still on the old version writes to it', async () => {
    const [old, next] = [openPage(), openPage()]
    const before = await open(old, 'upgraded', 1, createNotes)
    await put(before, 'a', 'one')
    await put(before, 'b', 'two')
    const lost = new Promise((resolve) => (before.onclose = resolve))

    const letThrough = old.hold()
    await open(next, 'upgraded', 2, (database) => database.createObjectStore('tags'))
    const late = put(before, 'c', 'late')
    letThrough()

    expect(await late).toBe('AbortError')
    await lost
    const after = await open(openPage(), 'upgraded', 2)
    expect(Array.from(after.objectStoreNames)).toEqual(['notes', 'tags'])
    expect(await allNotes(after)).toEqual(['one', 'two'])
  })

  it('waits for a slow app instead of starting with no database', async () => {
    await put(await open(openPage(), 'slow', 1, createNotes), 'a', 'one')

    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const page = openPage()
    const letThrough = page.hold()
    const upgrade = vi.fn()
    const opening = open(page, 'slow', 1, upgrade)
    await allThatCanHappen()
    vi.advanceTimersByTime(3_600_000)
    vi.useRealTimers()
    await allThatCanHappen()
    letThrough()

    expect(await allNotes(await opening)).toEqual(['one'])
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('fails to open a database the app cannot read, and leaves it as it was', async () => {
    await put(await open(openPage(), 'unreadable', 1, createNotes), 'a', 'one')
    const page = openPage()
    vi.spyOn(app.IDBObjectStore.prototype, 'getAll').mockImplementationOnce(() => {
      throw new DOMException('', 'DataError')
    })

    await expect(open(page, 'unreadable', 1, createNotes)).rejects.toMatchObject({
      name: 'DataError'
    })
    expect(await allNotes(await open(page, 'unreadable', 1, createNotes))).toEqual(['one'])
  })

  it('undoes in the page what the app had no room to keep', async () => {
    const page = openPage()
    const database = await open(page, 'full', 1, createNotes)
    await put(database, 'a', 'one')
    diskIsFull = true
    expect(await put(database, 'a', 'changed')).toBe('QuotaExceededError')
    expect(await allNotes(database)).toEqual(['one'])
    diskIsFull = false
    expect(await allNotes(await open(openPage(), 'full', 1))).toEqual(['one'])
  })

  it('keeps what two pages write that create the same database at once', async () => {
    const write = async (key: string): Promise<string> =>
      put(await open(openPage(), 'shared', 1, createNotes), key, key)
    expect(await Promise.all([write('a'), write('b')])).toEqual(['kept', 'kept'])
    expect(await allNotes(await open(openPage(), 'shared', 1))).toEqual(['a', 'b'])
  })

  it('lets the next page in when the one creating a database gives up', async () => {
    const failing = open(openPage(), 'given-up', 1, () => {
      throw new Error('the page made a mistake')
    })
    const next = open(openPage(), 'given-up', 1, createNotes)
    await expect(failing).rejects.toMatchObject({ name: 'AbortError' })
    expect(await allNotes(await next)).toEqual([])
  })

  it('does not bring back a removed database through a page that had it open', async () => {
    const [holder, remover] = [openPage(), openPage()]
    const database = await open(holder, 'removed', 1, createNotes)
    await put(database, 'a', 'one')
    const letThrough = holder.hold()
    await settled(remover.indexedDB.deleteDatabase('removed'))
    await allThatCanHappen()
    const late = put(database, 'b', 'two')
    letThrough()

    expect(await late).toBe('AbortError')
    expect(await openPage().indexedDB.databases()).not.toContainEqual({
      name: 'removed',
      version: 1
    })
  })
})
