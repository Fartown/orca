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
  send: (kind: string, fields?: object) => void,
  define: () => void,
  window: object,
  addEventListener: (type: string, listener: (event: object) => void) => void
) => { openDatabases: () => Databases; asked: Map<number, Line> }

const startGuest: Guest = runInThisContext(
  `(send, define, window, addEventListener) => {
    ${GUEST_DATABASES}
    return { openDatabases, asked }
  }`
)

/** The app's own IndexedDB, for which a full disk can be played. */
let diskIsFull = false
const device: (app: object) => Databases = runInThisContext(
  `(() => { ${PAGE_DATABASES_SCRIPT}\nreturn pageDatabases.createPageDatabases })()`
)
const { globals: app } = device({
  read: async () => ({ kept: null, isTurn: false }),
  list: async () => [],
  turn: async () => undefined,
  save: async () => {
    if (diskIsFull) {
      throw new DOMException('', 'QuotaExceededError')
    }
  },
  remove: async () => undefined,
  letGo: () => undefined
})

/** An html-box page and the app's end of it, with messages between them that take a while. */
function openPage(hostDatabases = hostHtmlBoxDatabases): {
  indexedDB: IDBFactory
  hold: () => () => void
  leave: () => void
} {
  let held: HtmlBoxHostMessage[] | null = null
  let isGone = false
  let onLeaving: ((event: object) => void) | null = null
  const receive = (message: HtmlBoxHostMessage): void => {
    if (message.kind === 'database') {
      const line = guest.asked.get(message.id)
      if (message.error) {
        line?.fail(new DOMException('', message.error))
      } else {
        line?.done(message)
      }
    } else if (message.kind === 'database-changed') {
      guest.openDatabases().changed(message.change)
    } else if (message.kind === 'database-gone') {
      guest.openDatabases().gone(message)
    }
  }
  const host = hostDatabases((message) => {
    const copy = structuredClone(message)
    setImmediate(() => (held ? held.push(copy) : isGone || receive(copy)))
  })
  const guest = startGuest(
    (kind, fields) => {
      const sent = structuredClone({ orcaHtmlBox: 'page', kind, ...fields })
      const message = readHtmlBoxGuestMessage(sent, 'page')
      setImmediate(() => message && host.receive(message))
    },
    () => undefined,
    globalThis,
    (type, listener) => {
      onLeaving = type === 'pagehide' ? listener : onLeaving
    }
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
    },
    /** Something else is in the frame from then on. */
    leave() {
      onLeaving?.({ persisted: false })
      isGone = true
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

function put(
  database: IDBDatabase,
  key: string,
  value: string,
  how: 'put' | 'add' = 'put'
): Promise<string> {
  const transaction = database.transaction('notes', 'readwrite')
  transaction.objectStore('notes')[how](value, key)
  return new Promise((resolve) => {
    transaction.oncomplete = () => resolve('kept')
    transaction.onabort = () => resolve(transaction.error?.name ?? 'aborted')
  })
}

const createJobs = (database: IDBDatabase): void => {
  database.createObjectStore('jobs', { autoIncrement: true })
}

/** Adds a record under a key the database gives out, and says which; or what came of it instead. */
function add(database: IDBDatabase, value: string): Promise<IDBValidKey | undefined> {
  const transaction = database.transaction('jobs', 'readwrite')
  const request = transaction.objectStore('jobs').add(value)
  return new Promise((resolve) => {
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => resolve(transaction.error?.name)
  })
}

const allJobs = (database: IDBDatabase): Promise<unknown[]> =>
  settled(database.transaction('jobs').objectStore('jobs').getAll())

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

  it.each([
    ['closed', 'the one it upgrades'],
    ['open', 'none, and is told to try again']
  ])('never upgrades a copy another page has overtaken: %s before, %s', async (before) => {
    const name = `overtaken while ${before}`
    const [writer, upgrader] = [openPage(), openPage()]
    const writing = await open(writer, name, 1, createNotes)
    await put(writing, 'a', 'one')
    const copy = await open(upgrader, name, 1)
    copy.onversionchange = () => copy.close()
    if (before === 'closed') {
      copy.close()
    }
    const letThrough = upgrader.hold()
    expect(await put(writing, 'b', 'committed')).toBe('kept')
    const createTags = (database: IDBDatabase): void => {
      database.createObjectStore('tags')
    }
    const upgrading = open(upgrader, name, 2, createTags).catch((error: DOMException) => error.name)
    await allThatCanHappen()
    letThrough()

    const upgraded = await upgrading
    if (before === 'open') {
      expect(upgraded).toBe('AbortError')
      await open(upgrader, name, 2, createTags)
    }
    const after = await open(openPage(), name, 2)
    expect(Array.from(after.objectStoreNames)).toEqual(['notes', 'tags'])
    expect(await allNotes(after)).toEqual(['one', 'committed'])
  })

  it('gives every record a key of its own that two pages add at once', async () => {
    const one = await open(openPage(), 'jobs', 1, createJobs)
    const other = await open(openPage(), 'jobs', 1)
    const keys = await Promise.all([add(one, 'first'), add(other, 'second')])
    expect(keys.toSorted()).toEqual([1, 2])
    const all = await allJobs(await open(openPage(), 'jobs', 1))
    expect(all.toSorted()).toEqual(['first', 'second'])
  })

  it('tells one of two windows that write at once that nothing of its own was kept', async () => {
    const here = await open(openPage(), 'windows', 1, createJobs)
    vi.resetModules()
    const otherWindow = await import('./html-box-database-host')
    const there = await open(openPage(otherWindow.hostHtmlBoxDatabases), 'windows', 1)
    expect(await add(here, 'before')).toBe(1)
    expect(await add(there, 'after')).toBe(2)

    const ends = await Promise.all([add(here, 'one'), add(there, 'other')])
    expect(ends).toContain(3)
    expect(ends).toContain('AbortError')
    const [refused, value] = ends[0] === 3 ? [there, 'other'] : [here, 'one']
    expect(await add(refused, value)).toBe(4)
    const all = await allJobs(await open(openPage(), 'windows', 1))
    expect(all.toSorted()).toEqual(['after', 'before', 'one', 'other'])
  })

  it('tells every page of a window what another window did before one of them wrote', async () => {
    const one = await open(openPage(), 'behind', 1, createNotes)
    const beside = await open(openPage(), 'behind', 1)
    vi.resetModules()
    const otherWindow = await import('./html-box-database-host')
    const there = await open(openPage(otherWindow.hostHtmlBoxDatabases), 'behind', 1)
    expect(await put(there, 'k', 'theirs', 'add')).toBe('kept')
    expect(await put(one, 'y', 'mine', 'add')).toBe('kept')

    expect(await put(beside, 'k', 'over theirs', 'add')).toBe('ConstraintError')
    expect(await allNotes(beside)).toEqual(['theirs', 'mine'])
    expect(await allNotes(await open(openPage(), 'behind', 1))).toEqual(['theirs', 'mine'])
  })

  it('lets others write after a page that went elsewhere while it waited to', async () => {
    const [writing, leaving] = [openPage(), openPage()]
    const first = await open(writing, 'left', 1, createNotes)
    const second = await open(leaving, 'left', 1)
    const letThrough = writing.hold()
    const long = put(first, 'a', 'one')
    await allThatCanHappen()
    void put(second, 'b', 'never')
    await allThatCanHappen()
    leaving.leave()
    letThrough()
    expect(await long).toBe('kept')

    const next = open(openPage(), 'left', 1).then((database) => put(database, 'c', 'three'))
    const waited = allThatCanHappen().then(allThatCanHappen)
    expect(await Promise.race([next, waited.then(() => 'still waiting')])).toBe('kept')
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

  it('tells a page that a database could not be removed, and has it still', async () => {
    const page = openPage()
    const database = await open(page, 'stuck', 1, createNotes)
    await put(database, 'a', 'one')
    database.close()
    diskIsFull = true
    await expect(settled(page.indexedDB.deleteDatabase('stuck'))).rejects.toMatchObject({
      name: 'QuotaExceededError'
    })
    diskIsFull = false
    const still = await open(page, 'stuck', 1)
    expect(await allNotes(still)).toEqual(['one'])
    still.close()
    await settled(page.indexedDB.deleteDatabase('stuck'))
    expect(await page.indexedDB.databases()).not.toContainEqual({ name: 'stuck', version: 1 })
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
