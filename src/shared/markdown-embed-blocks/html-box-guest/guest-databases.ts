import { PAGE_DATABASES_SCRIPT } from './page-databases.generated'

/** IndexedDB, set up on first use: held in the page, kept by the app. */
export const GUEST_DATABASES = [
  `const loadDatabases = () => { ${PAGE_DATABASES_SCRIPT}\nreturn pageDatabases.createPageDatabases }`,
  String.raw`let databases = null
const asked = new Map()
let questions = 0
// Waits as long as it takes: a page told too early that there is no database would replace the one there is.
const ask = (kind, fields) => new Promise((done, fail) => {
  const id = ++questions
  asked.set(id, { done, fail })
  send(kind, Object.assign({ id }, fields))
})
const openDatabases = () => (databases ??= loadDatabases()({
  read: (name, version) => ask('database-read', { name, version }),
  list: async () => (await ask('database-read', { name: null, version: null })).kept || [],
  turn: (name) => ask('database-turn', { name }),
  save: (change) => ask('database-save', { change }),
  remove: (name) => ask('database-remove', { name }),
  letGo: (name) => send('database-let-go', { name })
}))
// Other pages wait for this one to be done writing. A whole tab that is put aside takes its pages with it, and brings them back.
addEventListener('pagehide', (event) => { if (!event.persisted) send('gone') })
for (const name of ['indexedDB', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBFactory', 'IDBIndex', 'IDBKeyRange',
  'IDBObjectStore', 'IDBOpenDBRequest', 'IDBRequest', 'IDBTransaction', 'IDBVersionChangeEvent']) {
  define(window, name, () => openDatabases().globals[name], (value) =>
    Object.defineProperty(window, name, { configurable: true, writable: true, value }))
}
`
].join('\n')
