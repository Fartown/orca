/**
 * IndexedDB for a page whose frame has no origin of its own: the databases live in the page's memory
 * and the app keeps them. A database is fetched when it is first opened; a transaction that wrote
 * something completes once the app has kept it. `app` is the page's line to the app.
 */
// First: the library's modules import each other in a circle that only starts right from this one.
import FDBFactory from 'fake-indexeddb/build/esm/FDBFactory.js'
import FDBCursor from 'fake-indexeddb/build/esm/FDBCursor.js'
import FDBCursorWithValue from 'fake-indexeddb/build/esm/FDBCursorWithValue.js'
import FDBDatabase from 'fake-indexeddb/build/esm/FDBDatabase.js'
import FDBIndex from 'fake-indexeddb/build/esm/FDBIndex.js'
import FDBKeyRange from 'fake-indexeddb/build/esm/FDBKeyRange.js'
import FDBObjectStore from 'fake-indexeddb/build/esm/FDBObjectStore.js'
import FDBOpenDBRequest from 'fake-indexeddb/build/esm/FDBOpenDBRequest.js'
import FDBRequest from 'fake-indexeddb/build/esm/FDBRequest.js'
import FDBTransaction from 'fake-indexeddb/build/esm/FDBTransaction.js'
import FDBVersionChangeEvent from 'fake-indexeddb/build/esm/FDBVersionChangeEvent.js'
import forceCloseDatabase from 'fake-indexeddb/build/esm/forceCloseDatabase.js'
import FakeEvent from 'fake-indexeddb/build/esm/lib/FakeEvent.js'
import ObjectStore from 'fake-indexeddb/build/esm/lib/ObjectStore.js'
import { queueTask } from './task-queue.mjs'

/** Object store -> the keys written since it was last handed over. */
const written = new WeakMap()
const { storeRecord, deleteRecord, clear } = ObjectStore.prototype

function note(store, key) {
  const seen = written.get(store) ?? { cleared: false, keys: [] }
  seen.keys.push(key)
  written.set(store, seen)
}

ObjectStore.prototype.storeRecord = function (...args) {
  const key = storeRecord.apply(this, args)
  note(this, key)
  return key
}
ObjectStore.prototype.deleteRecord = function (key, rollbackLog) {
  const range = key instanceof FDBKeyRange ? key : FDBKeyRange.only(key)
  for (const record of this.records.values(range)) {
    note(this, record.key)
  }
  deleteRecord.call(this, key, rollbackLog)
}
ObjectStore.prototype.clear = function (rollbackLog) {
  written.set(this, { cleared: true, keys: [] })
  clear.call(this, rollbackLog)
}

const describe = (database) =>
  Array.from(database.rawObjectStores.values(), (store) => ({
    name: store.name,
    keyPath: store.keyPath,
    autoIncrement: store.autoIncrement,
    lastKey: store.keyGenerator ? store.keyGenerator.num : 0,
    indexes: Array.from(store.rawIndexes.values(), ({ name, keyPath, unique, multiEntry }) => ({
      name,
      keyPath,
      unique,
      multiEntry
    }))
  }))

/** What a store holds now for the keys written; everything, after its shape may have changed. */
function changesOf(store, whole) {
  const seen = whole
    ? { cleared: true, keys: Array.from(store.records.values(), (record) => record.key) }
    : written.get(store)
  written.delete(store)
  if (!seen) {
    return []
  }
  const change = { store: store.name, cleared: seen.cleared, puts: [], deletes: [] }
  for (const key of seen.keys) {
    const record = store.records.get(key)
    if (record) {
      change.puts.push([record.key, record.value])
    } else {
      change.deletes.push(key)
    }
  }
  return [change]
}

/** The stores a transaction may have written to; an upgrade reaches all of them. */
const storesOf = ({ db, mode, _scope: scope }) =>
  Array.from(db._rawDatabase.rawObjectStores.values()).filter(
    ({ name }) => mode === 'versionchange' || scope.has(name)
  )

function changeOf(transaction) {
  const { db, mode } = transaction
  const upgrade = mode === 'versionchange'
  return {
    name: db.name,
    from: upgrade ? db._oldVersion : db.version,
    version: db.version,
    stores: describe(db._rawDatabase),
    changes: storesOf(transaction).flatMap((store) => changesOf(store, upgrade))
  }
}

function fail(request, name) {
  request.result = undefined
  request.readyState = 'done'
  request.error = new DOMException('The database could not be read', name)
  request.dispatchEvent(new FakeEvent('error', { bubbles: true, cancelable: true }))
}

export function createPageDatabases(app) {
  /** Database name -> settled once the app's copy of it is in this page. */
  const copies = new Map()
  /** Database name -> what the page asked of it while its copy is on its way. */
  const waiting = new Map()
  /** Databases being put back; what that writes is not the page's doing. */
  const filling = new Set()

  const { _start: start, _abort: abort } = FDBTransaction.prototype
  FDBTransaction.prototype._start = function () {
    const busy = this._requests.some(({ request }) => request.readyState !== 'done')
    const change =
      busy || this.mode === 'readonly' || this._state === 'finished' || filling.has(this.db.name)
        ? null
        : changeOf(this)
    if (!change || (change.from === change.version && change.changes.length === 0)) {
      start.call(this)
      return
    }
    this._started = true
    this._state = 'committing'
    app.save(change).then(
      () => start.call(this),
      (error) => this._abort(error.name)
    )
  }
  FDBTransaction.prototype._abort = function (...args) {
    abort.apply(this, args)
    // Undoing went through the methods above, which took it for writing.
    storesOf(this).forEach((store) => written.delete(store))
    if (this.mode === 'versionchange' && !filling.has(this.db.name)) {
      app.letGo(this.db.name)
    }
  }

  class PageDatabases extends FDBFactory {
    open(name, ...version) {
      const request = super.open(...(arguments.length > 0 ? [String(name), ...version] : []))
      this._fetch(String(name), version[0] === undefined ? null : Math.floor(version[0]), request)
      return request
    }

    deleteDatabase(name) {
      const request = super.deleteDatabase(...(arguments.length > 0 ? [String(name)] : []))
      request.addEventListener('success', () => app.remove(String(name)))
      this._fetch(String(name), 0, request)
      return request
    }

    async databases() {
      const [open, kept] = await Promise.all([super.databases(), app.list()])
      return [...open, ...kept.filter(({ name }) => !copies.has(name))]
    }

    /** Whatever the page asks of a database waits in its queue until what was kept is back in it. */
    _fetch(name, version, request) {
      waiting.get(name)?.push(request)
      if (copies.has(name)) {
        return
      }
      const requests = [request]
      waiting.set(name, requests)
      const queue = this._connectionQueues.get(name)
      const copy = Promise.resolve(queue)
        .then(() => app.read(name, version))
        .then((saved) => (saved ? this._fill(name, saved) : undefined))
      const ready = new Promise((done) => {
        copy.then(
          () => {
            waiting.delete(name)
            done()
          },
          (error) => {
            // Starting with none instead would write over the one there is, so `ready` never comes.
            waiting.delete(name)
            copies.delete(name)
            this._databases.delete(name)
            this._connectionQueues.delete(name)
            requests.forEach((asked) => queueTask(() => fail(asked, error.name)))
          }
        )
      })
      copies.set(name, ready)
      this._connectionQueues.set(name, ready)
    }

    _fill(name, saved) {
      const builder = new FDBFactory()
      builder._databases = this._databases
      filling.add(name)
      return new Promise((done, failed) => {
        const request = builder.open(name, saved.version)
        request.onupgradeneeded = () => {
          for (const { records, indexes, lastKey, ...shape } of saved.stores) {
            const store = request.result.createObjectStore(shape.name, shape)
            for (const [key, value] of records) {
              storeRecord.call(store._rawObjectStore, { key, value }, false)
            }
            if (store._rawObjectStore.keyGenerator) {
              store._rawObjectStore.keyGenerator.num = lastKey
            }
            for (const index of indexes) {
              store.createIndex(index.name, index.keyPath, index)
            }
          }
        }
        request.onerror = () => failed(request.error)
        request.onsuccess = () => {
          request.result.close()
          done()
        }
      }).finally(() => filling.delete(name))
    }
  }

  const factory = new PageDatabases()
  const write = ({ name, version, changes }) => {
    const database = factory._databases.get(name)
    if (!database || database.version !== version) {
      return
    }
    for (const change of changes) {
      const store = database.rawObjectStores.get(change.store)
      if (store) {
        if (change.cleared) {
          clear.call(store)
        }
        change.puts.forEach(([key, value]) => storeRecord.call(store, { key, value }, false))
        change.deletes.forEach((key) => deleteRecord.call(store, key))
      }
    }
  }
  return {
    /** Another page wrote to a database this one has. */
    changed(change) {
      copies.get(change.name)?.then(() => write(change))
    },
    /** Another page upgraded a database this one has, or removed it: this copy must not be written back. */
    gone({ name, version }) {
      copies.delete(name)
      const database = factory._databases.get(name)
      factory._databases.delete(name)
      const isOpen = (connection) => !connection._closePending
      for (const connection of database?.connections.filter(isOpen) ?? []) {
        const { version: oldVersion } = database
        const event = new FDBVersionChangeEvent('versionchange', {
          oldVersion,
          newVersion: version
        })
        queueTask(() => connection.dispatchEvent(event))
        queueTask(() => isOpen(connection) && forceCloseDatabase(connection))
      }
    },
    globals: {
      indexedDB: factory,
      IDBCursor: FDBCursor,
      IDBCursorWithValue: FDBCursorWithValue,
      IDBDatabase: FDBDatabase,
      IDBFactory: PageDatabases,
      IDBIndex: FDBIndex,
      IDBKeyRange: FDBKeyRange,
      IDBObjectStore: FDBObjectStore,
      IDBOpenDBRequest: FDBOpenDBRequest,
      IDBRequest: FDBRequest,
      IDBTransaction: FDBTransaction,
      IDBVersionChangeEvent: FDBVersionChangeEvent
    }
  }
}
