import { createCoalescingKeyedRunner } from '../../../../src/shared/concurrency/coalescing-keyed-runner'
import { runKeyedSerializedOperation } from '../../../../src/shared/concurrency/keyed-serialized-operations'
import { memoizeSuccessfulLoad } from '../../../../src/shared/concurrency/memoize-successful-load'
import type { HtmlBoxKeeping } from '../../../../src/shared/markdown-embed-blocks/html-box-connection'
import type {
  HtmlBoxDatabaseChange,
  HtmlBoxKeptDatabase
} from '../../../../src/shared/markdown-embed-blocks/html-box-databases'
import type {
  HtmlBoxStorage,
  HtmlBoxStorageChange
} from '../../../../src/shared/markdown-embed-blocks/html-box-messages'
import { eraseKeptRows, readKeptRows, writeKeptRows } from './kept-rows'
import { fromKeptValue, toKeptValue } from './kept-values'

const STORAGE = 'storage'
const DATABASES = 'databases'
const databaseRow = (name: string): string => `database/${name}`

type KeptStore = HtmlBoxDatabaseChange['stores'][number]
type KeptRecord = HtmlBoxDatabaseChange['changes'][number]['puts'][number]
type Database = {
  version: number
  stores: KeptStore[]
  records: Map<string, Map<string, KeptRecord>>
}
type WrittenDatabase = { version: number; stores: KeptStore[]; records: [string, KeptRecord[]][] }

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Two keys are the same key when they are written the same way. */
const keyName = async (key: IDBValidKey): Promise<string> => JSON.stringify(await toKeptValue(key))

/** What the phone has kept, and no more than that. */
let storage: ReadonlyMap<string, string> = new Map()
const loadStorage = memoizeSuccessfulLoad(async () => {
  const kept = await readKeptRows(STORAGE)
  const entries = Object.entries(isFields(kept) ? kept : {})
  storage = new Map(entries.map(([key, value]) => [key, String(value)]))
})
type Listener = (change: HtmlBoxStorageChange, from: string | null) => void
const listeners = new Set<Listener>()
const tell: Listener = (change, from) => listeners.forEach((listener) => listener(change, from))

type Wanted = {
  change: HtmlBoxStorageChange
  from: string
  answer: (still: HtmlBoxStorageChange[] | null) => void
}
/** Changes that came while the ones before them were being kept, in the order they were made. */
const waiting: Wanted[] = []
const inTurn = createCoalescingKeyedRunner<void>()

function changed(before: ReadonlyMap<string, string>, wanted: Wanted[]): Map<string, string> {
  const after = new Map(before)
  for (const { change } of wanted) {
    if (change.key === null) {
      after.clear()
    } else if (change.value === null) {
      after.delete(change.key)
    } else {
      after.set(change.key, change.value)
    }
  }
  return after
}

/** What a page has to go back to whose change was not kept. */
const stillThere = ({ key }: HtmlBoxStorageChange): HtmlBoxStorageChange[] =>
  key === null
    ? Array.from(storage, ([each, value]) => ({ key: each, value }))
    : [{ key, value: storage.get(key) ?? null }]

const isTooMuch = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'QuotaExceededError'

/** Every page is answered in its turn, or the count of what was done for it would be off. */
async function keepChanges(wanted: Wanted[]): Promise<void> {
  const next = changed(storage, wanted)
  try {
    await writeKeptRows(STORAGE, Object.fromEntries(next))
  } catch (error) {
    if (wanted.length === 1 || !isTooMuch(error)) {
      wanted.forEach(({ change, answer }) => answer(stillThere(change)))
      return
    }
    // One of them may be too large; the others need not go with it.
    for (const each of wanted) {
      await keepChanges([each])
    }
    return
  }
  storage = next
  for (const { change, from, answer } of wanted) {
    tell(change, from)
    answer(null)
  }
}

/** Databases a page has asked for since the app started; null for one there is not. */
const databases = new Map<string, Promise<Database | null>>()
/** For `indexedDB.databases()` alone: a database is there, and opens, whether or not it is listed. */
let versions: ReadonlyMap<string, number> = new Map()
const loadVersions = memoizeSuccessfulLoad(async () => {
  const kept = await readKeptRows(DATABASES)
  const entries = Object.entries(isFields(kept) ? kept : {})
  versions = new Map(entries.map(([name, version]) => [name, Number(version)]))
})
const listing = new Map<string, Promise<void>>()
const listDatabase = (name: string, version: number | null): Promise<void> =>
  runKeyedSerializedOperation(listing, DATABASES, async () => {
    await loadVersions()
    if (versions.get(name) === (version ?? undefined)) {
      return
    }
    const next = new Map(versions)
    if (version === null) {
      next.delete(name)
    } else {
      next.set(name, version)
    }
    await writeKeptRows(DATABASES, Object.fromEntries(next))
    versions = next
  })

async function readDatabase(name: string): Promise<Database | null> {
  const row = await readKeptRows(databaseRow(name))
  if (row === null) {
    return null
  }
  // Written by this module alone, in the shape of WrittenDatabase.
  const kept: unknown = fromKeptValue(row)
  if (!isFields(kept) || !Array.isArray(kept.stores) || !Array.isArray(kept.records)) {
    throw new DOMException('This database is in a form unknown here.', 'UnknownError')
  }
  const records = new Map<string, Map<string, KeptRecord>>()
  for (const [store, entries] of kept.records) {
    const byKey = new Map<string, KeptRecord>()
    for (const [key, value] of entries) {
      byKey.set(await keyName(key), [key, value])
    }
    records.set(store, byKey)
  }
  return { version: Number(kept.version), stores: kept.stores, records }
}

function openDatabase(name: string): Promise<Database | null> {
  const open = databases.get(name) ?? readDatabase(name)
  databases.set(name, open)
  open.catch(() => databases.delete(name))
  return open
}

function writtenDatabase({ version, stores, records }: Database): Promise<unknown> {
  const written: WrittenDatabase = {
    version,
    stores,
    records: Array.from(records, ([store, byKey]) => [store, Array.from(byKey.values())])
  }
  return toKeptValue(written)
}

const inOrder = ([one]: KeptRecord, [other]: KeptRecord): number => indexedDB.cmp(one, other)

const onPhone: HtmlBoxKeeping = {
  change: (change, from) =>
    new Promise((answer) => {
      waiting.push({ change, from, answer })
      void inTurn(STORAGE, 'keep', () => keepChanges(waiting.splice(0)))
    }),
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  databases: {
    async read(name): Promise<HtmlBoxKeptDatabase | null> {
      const database = await openDatabase(name)
      return (
        database && {
          version: database.version,
          stores: database.stores.map((store) => ({
            ...store,
            records: Array.from(database.records.get(store.name)?.values() ?? []).sort(inOrder)
          }))
        }
      )
    },
    async list() {
      await loadVersions()
      return Array.from(versions, ([name, version]) => ({ name, version }))
    },
    async save({ name, from, version, stores, changes }) {
      const present = await openDatabase(name)
      if ((present?.version ?? 0) !== from) {
        return { kept: false, version: present?.version ?? 0 }
      }
      // An upgrade may have dropped or renamed stores; it comes with every record there still is.
      const records = new Map(from === version ? present?.records : null)
      for (const { store, cleared, puts, deletes } of changes) {
        const byKey = new Map(cleared ? null : records.get(store))
        for (const record of puts) {
          byKey.set(await keyName(record[0]), record)
        }
        for (const key of deletes) {
          byKey.delete(await keyName(key))
        }
        records.set(store, byKey)
      }
      const database = { version, stores, records }
      await writeKeptRows(databaseRow(name), await writtenDatabase(database))
      databases.set(name, Promise.resolve(database))
      await listDatabase(name, version).catch(() => undefined)
      return { kept: true, version }
    },
    async remove(name) {
      await eraseKeptRows(databaseRow(name))
      databases.set(name, Promise.resolve(null))
      await listDatabase(name, null).catch(() => undefined)
    }
  }
}

/** For what a site answered with: it neither sees what the reader's pages keep nor adds to it. */
const nothingKept: HtmlBoxKeeping = {
  change: () => null,
  subscribe: () => () => undefined,
  databases: {
    read: async () => null,
    list: async () => [],
    save: async ({ version }) => ({ kept: true, version }),
    remove: async () => undefined
  }
}

/** Where pages on this phone keep things: the phone's own store, since the app's page has none. */
export async function openKeepingOnPhone(isAnswer: boolean): Promise<{
  /** What a page that starts now finds; what changes later, it hears from `keeping`. */
  storage: () => HtmlBoxStorage
  keeping: HtmlBoxKeeping
}> {
  if (isAnswer) {
    return { storage: () => ({}), keeping: nothingKept }
  }
  await loadStorage()
  return { storage: () => Object.fromEntries(storage), keeping: onPhone }
}
