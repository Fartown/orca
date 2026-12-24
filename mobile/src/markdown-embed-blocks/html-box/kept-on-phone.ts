import type { HtmlBoxKeeping } from '../../../../src/shared/markdown-embed-blocks/html-box-connection'
import type {
  HtmlBoxDatabaseChange,
  HtmlBoxKeptDatabase
} from '../../../../src/shared/markdown-embed-blocks/html-box-databases'
import type {
  HtmlBoxStorage,
  HtmlBoxStorageChange
} from '../../../../src/shared/markdown-embed-blocks/html-box-messages'
import { memoizeSuccessfulLoad } from '../../../../src/shared/concurrency/memoize-successful-load'
import { keepRows, readKeptRows } from './kept-rows'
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

const storage = new Map<string, string>()
const loadStorage = memoizeSuccessfulLoad(async () => {
  const kept = await readKeptRows(STORAGE)
  for (const [key, value] of Object.entries(isFields(kept) ? kept : {})) {
    storage.set(key, String(value))
  }
})
type Listener = (change: HtmlBoxStorageChange, from: string | null) => void
const listeners = new Set<Listener>()

/** Databases a page has asked for since the app started; null for one there is not. */
const databases = new Map<string, Promise<Database | null>>()
const versions = new Map<string, number>()
const loadVersions = memoizeSuccessfulLoad(async () => {
  const kept = await readKeptRows(DATABASES)
  for (const [name, version] of Object.entries(isFields(kept) ? kept : {})) {
    versions.set(name, Number(version))
  }
})

async function readDatabase(name: string): Promise<Database | null> {
  // Written by this module alone, in the shape of WrittenDatabase.
  const kept: unknown = fromKeptValue(await readKeptRows(databaseRow(name)))
  if (!isFields(kept) || !Array.isArray(kept.stores) || !Array.isArray(kept.records)) {
    return null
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

async function keepDatabase(name: string, version: number | null): Promise<void> {
  await loadVersions()
  if (versions.get(name) !== (version ?? undefined)) {
    if (version === null) {
      versions.delete(name)
    } else {
      versions.set(name, version)
    }
    await keepRows(DATABASES, async () => Object.fromEntries(versions))
  }
  await keepRows(databaseRow(name), async () => {
    const database = await databases.get(name)
    if (!database) {
      return null
    }
    const records = Array.from(
      database.records,
      ([store, byKey]): WrittenDatabase['records'][0] => [store, Array.from(byKey.values())]
    )
    return toKeptValue({ version: database.version, stores: database.stores, records })
  })
}

const inOrder = ([one]: KeptRecord, [other]: KeptRecord): number => indexedDB.cmp(one, other)

const onPhone: HtmlBoxKeeping = {
  change(change, from) {
    const { key, value } = change
    if (key === null) {
      storage.clear()
    } else if (value === null) {
      storage.delete(key)
    } else {
      storage.set(key, value)
    }
    keepRows(STORAGE, async () => Object.fromEntries(storage)).catch(() => undefined)
    listeners.forEach((listener) => listener(change, from))
    return null
  },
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
      const records = from === version && present ? present.records : new Map()
      for (const { store, cleared, puts, deletes } of changes) {
        const byKey: Map<string, KeptRecord> = (!cleared && records.get(store)) || new Map()
        for (const record of puts) {
          byKey.set(await keyName(record[0]), record)
        }
        for (const key of deletes) {
          byKey.delete(await keyName(key))
        }
        records.set(store, byKey)
      }
      databases.set(name, Promise.resolve({ version, stores, records }))
      try {
        await keepDatabase(name, version)
      } catch (error) {
        // What was not kept is not there either: the next page reads what is.
        databases.delete(name)
        throw error
      }
      return { kept: true, version }
    },
    async remove(name) {
      databases.set(name, Promise.resolve(null))
      await keepDatabase(name, null)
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
  storage: HtmlBoxStorage
  keeping: HtmlBoxKeeping
}> {
  if (isAnswer) {
    return { storage: {}, keeping: nothingKept }
  }
  await loadStorage()
  return { storage: Object.fromEntries(storage), keeping: onPhone }
}
