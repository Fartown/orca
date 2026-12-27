/**
 * IndexedDB for a page whose frame has no origin of its own: the databases live in the page's memory
 * and the app keeps them. A database is fetched when it is first opened; a transaction that may write
 * starts when no other page is at it, and completes once the app has kept what it wrote. `app` is the
 * page's line to the app.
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
  /** Databases being put back; what that writes is not the page's doing. */
  const filling = new Set()
  /** Transactions no other page can write beside, and databases kept free for an upgrade about to start. */
  const turns = new WeakSet()
  const held = new Set()

  const forget = (name) => {
    copies.delete(name)
    factory._databases.delete(name)
  }
  const endTurn = (transaction) =>
    turns.delete(transaction) ||
    (transaction.mode === 'versionchange' && held.delete(transaction.db.name))
  /** Not one on a copy the page had to forget while it waited. */
  const isCurrent = ({ db }) => factory._databases.get(db.name) === db._rawDatabase

  const { _start: start, _abort: abort } = FDBTransaction.prototype
  FDBTransaction.prototype._start = function () {
    const { name } = this.db
    const writes = this.mode !== 'readonly' && !filling.has(name)
    if (writes && !this._started) {
      this._started = true
      if (this.mode !== 'versionchange' || !held.delete(name)) {
        app.turn(name).then(
          () => {
            if (this._state === 'finished') {
              app.letGo(name)
              return
            }
            turns.add(this)
            if (isCurrent(this)) {
              this._start()
            } else {
              this._abort('AbortError')
            }
          },
          (error) => this._state !== 'finished' && this._abort(error.name)
        )
        return
      }
      turns.add(this)
    }
    const isBusy = this._requests.some(({ request }) => request.readyState !== 'done')
    if (!writes || isBusy || this._state === 'finished') {
      start.call(this)
      return
    }
    const change = changeOf(this)
    endTurn(this)
    if (change.from === change.version && change.changes.length === 0) {
      app.letGo(name)
      start.call(this)
      return
    }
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
    if (endTurn(this)) {
      app.letGo(this.db.name)
    }
  }

  /** What the page asked of its databases and the library has yet to begin with, in that order. */
  const asked = []
  /** Database name -> settled when the last thing asked of it is done. */
  const tails = new Map()
  /** The library takes the queue of a database and puts itself at its end, one request after the other. */
  let begun
  const queues = {
    get(name) {
      const ask = asked.splice(
        asked.findIndex((one) => one.name === name),
        1
      )[0]
      ask.ready = (tails.get(name) ?? Promise.resolve()).then(() => prepare(ask))
      begun = ask
      // Its step for one that could not be made ready never comes.
      return new Promise((go) => ask.ready.then((isReady) => isReady && go()))
    },
    set(name, done) {
      const ask = begun
      tails.set(
        name,
        ask.ready.then((isReady) => (isReady ? done.then(() => ask.after) : undefined))
      )
    }
  }

  async function prepare({ name, version, request }) {
    const database = factory._databases.get(name)
    const isInUse =
      database?.connections.length > 0 ||
      database?.transactions.some(({ _state: state }) => state !== 'finished')
    if (!isInUse && version !== 0 && (version ?? 1) > (database?.version ?? 0)) {
      // Read anew: the app then lets no other page in before the upgrade is done.
      forget(name)
    }
    try {
      while (!copies.has(name)) {
        const { kept, isTurn } = await app.read(name, version)
        if (isTurn) {
          held.add(name)
        }
        const copy = kept ? fill(name, kept) : Promise.resolve()
        copies.set(name, copy)
        await copy
      }
      return true
    } catch (error) {
      // Starting with none instead would write over the one there is.
      forget(name)
      if (held.delete(name)) {
        app.letGo(name)
      }
      queueTask(() => fail(request, error.name))
      return false
    }
  }

  function fill(name, saved) {
    const builder = new FDBFactory()
    builder._databases = factory._databases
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

  class PageDatabases extends FDBFactory {
    _connectionQueues = queues

    open(name, ...version) {
      const request = super.open(...(arguments.length > 0 ? [String(name), ...version] : []))
      asked.push({
        name: String(name),
        version: version[0] === undefined ? null : Math.floor(version[0]),
        request
      })
      return request
    }

    deleteDatabase(name) {
      const request = super.deleteDatabase(...(arguments.length > 0 ? [String(name)] : []))
      const ask = { name: String(name), version: 0, request }
      asked.push(ask)
      const tell = request.dispatchEvent
      request.dispatchEvent = (event) => {
        if (event.type !== 'success') {
          return tell.call(request, event)
        }
        // The page hears that it is gone once it is gone from the app too.
        request.readyState = 'pending'
        ask.after = app.remove(ask.name).then(
          () =>
            queueTask(() => {
              request.readyState = 'done'
              tell.call(request, event)
            }),
          (error) => {
            forget(ask.name)
            queueTask(() => fail(request, error.name))
          }
        )
        return true
      }
      return request
    }

    async databases() {
      const [open, kept] = await Promise.all([super.databases(), app.list()])
      return [...open, ...kept.filter(({ name }) => !factory._databases.has(name))]
    }
  }

  const factory = new PageDatabases()
  const write = ({ name, version, stores, changes }) => {
    const database = factory._databases.get(name)
    if (!database) {
      return
    }
    if (database.version !== version) {
      // An upgrade under way here missed this; it must not be kept.
      forget(name)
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
    // A key that was given out is not given out again, though its record may be gone.
    for (const { name: store, lastKey } of stores) {
      const keys = database.rawObjectStores.get(store)?.keyGenerator
      if (keys) {
        keys.num = Math.max(keys.num, lastKey)
      }
    }
  }
  return {
    /** Another page wrote to a database this one has. */
    changed(change) {
      copies.get(change.name)?.then(
        () => write(change),
        () => undefined
      )
    },
    /** Another page upgraded a database this one has, or removed it: this copy must not be written back. */
    gone({ name, version }) {
      const database = factory._databases.get(name)
      forget(name)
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
