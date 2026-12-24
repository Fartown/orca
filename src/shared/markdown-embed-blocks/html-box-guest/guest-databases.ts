import { PAGE_DATABASES_SCRIPT } from './page-databases.generated'

/** IndexedDB, set up on first use: held in the page, kept by the app. */
export const GUEST_DATABASES = [
  `const loadDatabases = () => { ${PAGE_DATABASES_SCRIPT}\nreturn pageDatabases.createPageDatabases }`,
  String.raw`let databases = null
const asked = new Map()
let questions = 0
const ask = (name) => new Promise((answer) => {
  const id = ++questions
  asked.set(id, answer)
  send('database-read', { id, name })
  // An app that keeps no databases never answers; the page then starts with none.
  startTimeout(() => { if (asked.delete(id)) answer(null) }, 3000)
})
const openDatabases = () => (databases ??= loadDatabases()({
  read: ask,
  list: async () => (await ask(null)) || [],
  save: (change) => send('database-save', { change }),
  remove: (name) => send('database-remove', { name })
}))
for (const name of ['indexedDB', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBFactory', 'IDBIndex', 'IDBKeyRange',
  'IDBObjectStore', 'IDBOpenDBRequest', 'IDBRequest', 'IDBTransaction', 'IDBVersionChangeEvent']) {
  define(window, name, () => openDatabases().globals[name], (value) =>
    Object.defineProperty(window, name, { configurable: true, writable: true, value }))
}
`
].join('\n')
