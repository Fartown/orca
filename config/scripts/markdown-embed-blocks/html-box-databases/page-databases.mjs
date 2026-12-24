/**
 * IndexedDB for a page whose frame has no origin of its own: the databases live in the page's memory
 * and the app keeps them. A database is fetched when it is first opened; every transaction that ends
 * hands over the records it touched. `app` is the page's line to the app.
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
import ObjectStore from 'fake-indexeddb/build/esm/lib/ObjectStore.js'

/** Object store -> the keys written since it was last handed over. */
const written = new WeakMap()
const { storeRecord, deleteRecord, clear } = ObjectStore.prototype

function note(store, key) {
  const seen = written.get(store) ?? { cleared: false, keys: [] }
  seen.keys.push(key)
  written.set(store, seen)
}

// Undoing an aborted transaction goes through the same methods, so its keys are handed over as they end up.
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

export function createPageDatabases(app) {
  const known = new Set()
  const filling = new Set()

  const finish = FDBTransaction.prototype._markFinished
  FDBTransaction.prototype._markFinished = function () {
    finish.call(this)
    const database = this.db._rawDatabase
    if (this.mode === 'readonly' || database.version === 0) {
      return
    }
    const stores = Array.from(database.rawObjectStores.values())
    const changes = stores.flatMap((store) => changesOf(store, this.mode === 'versionchange'))
    if (!filling.has(database.name)) {
      app.save({
        name: database.name,
        version: database.version,
        stores: describe(database),
        changes
      })
    }
  }

  class PageDatabases extends FDBFactory {
    open(name, ...version) {
      if (arguments.length > 0) {
        this._fetch(String(name))
      }
      return super.open(...(arguments.length > 0 ? [String(name), ...version] : []))
    }

    deleteDatabase(name) {
      this._fetch(String(name))
      const request = super.deleteDatabase(String(name))
      request.addEventListener('success', () => app.remove(String(name)))
      return request
    }

    async databases() {
      const [open, kept] = await Promise.all([super.databases(), app.list()])
      return [...open, ...kept.filter(({ name }) => !known.has(name))]
    }

    /** Whatever the page asks of a database waits in its queue until what was kept is back in it. */
    _fetch(name) {
      if (!known.has(name)) {
        known.add(name)
        const kept = app.read(name).then((saved) => (saved ? this._fill(name, saved) : undefined))
        this._connectionQueues.set(
          name,
          kept.catch(() => undefined)
        )
      }
    }

    _fill(name, saved) {
      const builder = new FDBFactory()
      builder._databases = this._databases
      filling.add(name)
      return new Promise((done) => {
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
        request.onerror = done
        request.onsuccess = () => {
          request.result.close()
          done()
        }
      }).finally(() => filling.delete(name))
    }
  }

  const factory = new PageDatabases()
  return {
    /** Another page changed a database this one may hold too. */
    changed({ name, version, changes }) {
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
