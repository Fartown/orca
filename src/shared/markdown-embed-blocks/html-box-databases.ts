/** The IndexedDB databases of html-box pages, kept in the app's own; see `html-box-guest/guest-databases`. */
import { createNonSecureContextUuid } from '../identifiers/non-secure-context-uuid'

type KeptIndex = { name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean }

type KeptStore = {
  name: string
  keyPath: string | string[] | null
  autoIncrement: boolean
  /** The last number the store gave out as a key. */
  lastKey: number
  indexes: KeptIndex[]
}

type KeptRecord = [key: IDBValidKey, value: unknown]

type StoreChange = {
  store: string
  cleared: boolean
  puts: KeptRecord[]
  deletes: IDBValidKey[]
}

/** What one transaction of a page left behind, and the shape its database has now. */
export type HtmlBoxDatabaseChange = {
  name: string
  /** The version the page worked on; below `version` when the transaction was an upgrade. */
  from: number
  version: number
  stores: KeptStore[]
  changes: StoreChange[]
}

export type HtmlBoxKeptDatabase = {
  version: number
  /** Tells this state of the database from the one before and after it. */
  revision?: string
  stores: (KeptStore & { records: KeptRecord[] })[]
}

export type HtmlBoxDatabases = {
  /** Null for one there is not; rejects when that cannot be told. */
  read: (name: string) => Promise<HtmlBoxKeptDatabase | null>
  list: () => Promise<{ name: string; version: number }[]>
  /**
   * Keeps a change and answers with the version there is then, 0 for none. Nothing of it is kept
   * when it was made to a copy that has been overtaken: of another version, or of another
   * `revision` where one is given.
   */
  save: (
    change: HtmlBoxDatabaseChange,
    revision?: string | null
  ) => Promise<{ kept: boolean; version: number; revision?: string }>
  /** Rejects when the database is still there. */
  remove: (name: string) => Promise<void>
  /** The state a database is in, null for none; only where other windows write to it too. */
  revision?: (name: string) => Promise<string | null>
}

const SHAPES = 'databases'
const RECORDS = 'records'

type Fields = Record<string, unknown>

function fieldsOf(value: unknown): Fields {
  return typeof value === 'object' && value !== null ? { ...value } : {}
}

function listOf<T>(value: unknown, read: (entry: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(read).filter((entry) => entry !== null) : []
}

const readName = (value: unknown): string | null => (typeof value === 'string' ? value : null)

function readKeyPath(value: unknown): string | string[] | null {
  return Array.isArray(value) ? listOf(value, readName) : readName(value)
}

function isKey(value: unknown): value is IDBValidKey {
  try {
    return indexedDB.cmp(value, value) === 0
  } catch {
    return false
  }
}

function readIndex(value: unknown): KeptIndex | null {
  const { name, keyPath, unique, multiEntry } = fieldsOf(value)
  const path = readKeyPath(keyPath)
  return typeof name === 'string' && path !== null
    ? { name, keyPath: path, unique: unique === true, multiEntry: multiEntry === true }
    : null
}

function readStore(value: unknown): KeptStore | null {
  const { name, keyPath, autoIncrement, lastKey, indexes } = fieldsOf(value)
  return typeof name === 'string'
    ? {
        name,
        keyPath: readKeyPath(keyPath),
        autoIncrement: autoIncrement === true,
        lastKey: typeof lastKey === 'number' ? lastKey : 0,
        indexes: listOf(indexes, readIndex)
      }
    : null
}

function readRecord(value: unknown): KeptRecord | null {
  return Array.isArray(value) && isKey(value[0]) ? [value[0], value[1]] : null
}

function readStoreChange(value: unknown): StoreChange | null {
  const { store, cleared, puts, deletes } = fieldsOf(value)
  return typeof store === 'string'
    ? {
        store,
        cleared: cleared === true,
        puts: listOf(puts, readRecord),
        deletes: listOf(deletes, (key) => (isKey(key) ? key : null))
      }
    : null
}

export function readHtmlBoxDatabaseChange(value: unknown): HtmlBoxDatabaseChange | null {
  const { from, changes } = fieldsOf(value)
  const shape = readShape(value)
  return shape && typeof from === 'number'
    ? { ...shape, from, changes: listOf(changes, readStoreChange) }
    : null
}

type Shape = Pick<HtmlBoxDatabaseChange, 'name' | 'version' | 'stores'>

function readShape(value: unknown): Shape | null {
  const { name, version, stores } = fieldsOf(value)
  return typeof name === 'string' && typeof version === 'number'
    ? { name, version, stores: listOf(stores, readStore) }
    : null
}

/** The state a kept database is in, null for none; those kept before there were such marks have an empty one. */
function revisionOf(shape: unknown): string | null {
  const { name, revision } = fieldsOf(shape)
  return typeof name === 'string' ? (readName(revision) ?? '') : null
}

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

let opened: Promise<IDBDatabase> | null = null

type Kept = { transaction: IDBTransaction; shapes: IDBObjectStore; records: IDBObjectStore }

async function openKept(mode: IDBTransactionMode): Promise<Kept> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('orca-html-box', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SHAPES)
      request.result.createObjectStore(RECORDS)
    }
    request.onsuccess = () => {
      request.result.onclose = () => (opened = null)
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  })
  opened.catch(() => (opened = null))
  const transaction = (await opened).transaction([SHAPES, RECORDS], mode)
  return {
    transaction,
    shapes: transaction.objectStore(SHAPES),
    records: transaction.objectStore(RECORDS)
  }
}

/** Settles once what the transaction did is kept, or none of it is: a full disk included. */
function ended(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}

/** Records are keyed by database, store and their own key; every key under `path` and no other. */
function under(...path: string[]): IDBKeyRange {
  return IDBKeyRange.bound(path, [...path.slice(0, -1), `${path.at(-1)}\0`], false, true)
}

async function read(name: string): Promise<HtmlBoxKeptDatabase | null> {
  const { shapes, records } = await openKept('readonly')
  const kept = await resultOf(shapes.get(name))
  const shape = readShape(kept)
  if (!shape) {
    return null
  }
  const stores = shape.stores.map(async (store) => {
    const range = under(name, store.name)
    const [keys, values] = await Promise.all([
      resultOf(records.getAllKeys(range)),
      resultOf(records.getAll(range))
    ])
    return {
      ...store,
      records: listOf(keys, (key) => (Array.isArray(key) ? key[2] : null)).map(
        (key, index): KeptRecord => [key, values[index]]
      )
    }
  })
  return {
    version: shape.version,
    revision: revisionOf(kept) ?? '',
    stores: await Promise.all(stores)
  }
}

async function list(): Promise<{ name: string; version: number }[]> {
  const { shapes } = await openKept('readonly')
  return listOf(await resultOf(shapes.getAll()), readShape).map(({ name, version }) => ({
    name,
    version
  }))
}

async function revision(name: string): Promise<string | null> {
  const { shapes } = await openKept('readonly')
  return revisionOf(await resultOf(shapes.get(name)))
}

type Saved = Awaited<ReturnType<HtmlBoxDatabases['save']>>

async function save(change: HtmlBoxDatabaseChange, madeTo?: string | null): Promise<Saved> {
  const { name, from, version, stores } = change
  const { transaction, shapes, records } = await openKept('readwrite')
  const write = async (): Promise<Saved> => {
    const kept = await resultOf(shapes.get(name))
    const present = readShape(kept)?.version ?? 0
    if (present !== from || (madeTo !== undefined && madeTo !== revisionOf(kept))) {
      return { kept: false, version: present }
    }
    const revision = createNonSecureContextUuid()
    shapes.put({ name, version, stores, revision }, name)
    if (from !== version) {
      // An upgrade may have dropped or renamed stores; it comes with every record there still is.
      records.delete(under(name))
    }
    for (const { store, cleared, puts, deletes } of change.changes) {
      if (cleared) {
        records.delete(under(name, store))
      }
      puts.forEach(([key, value]) => records.put(value, [name, store, key]))
      deletes.forEach((key) => records.delete([name, store, key]))
    }
    return { kept: true, version, revision }
  }
  const [outcome] = await Promise.all([write(), ended(transaction)])
  return outcome
}

async function remove(name: string): Promise<void> {
  const { transaction, shapes, records } = await openKept('readwrite')
  shapes.delete(name)
  records.delete(under(name))
  await ended(transaction)
}

/** Keeps them in an IndexedDB of the app's own. */
export const browserDatabases: HtmlBoxDatabases = { read, list, save, remove, revision }
