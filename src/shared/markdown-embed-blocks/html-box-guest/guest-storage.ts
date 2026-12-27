export const GUEST_STORAGE = String.raw`// —— Storage. The frame has no origin of its own, so the browser refuses it all three kinds.
// A page that reloads itself starts over from its first storage, unless its window carries the rest.
let kept = null
try { kept = JSON.parse(window.name) } catch (_) {}
if (!kept || kept.channel !== C.channel) kept = { local: C.storage, session: {} }
const local = new Map(Object.entries(kept.local))
const session = new Map(Object.entries(kept.session))
const sizeOf = (items) => { let total = 0; items.forEach((value, key) => { total += C.storageKeyCost + key.length + value.length }); return total }
session.room = C.storageLimit
local.room = kept.room ?? C.storageRoom
// Key -> which of this page's writes was the last to it; null for the last time it cleared them all.
const writes = new Map()
let written = 0
const isPending = (key, heard) => writes.get(key) > heard || writes.get(null) > heard
// What the app has now, after so many of this page's writes: one that is still on its way stands.
const hearStored = ({ changes, heard }) => {
  const before = new Map(local)
  for (const { key, value } of changes) {
    if (isPending(key, heard)) continue
    if (key === null) before.forEach((_, each) => isPending(each, heard) || local.delete(each))
    else if (value === null) local.delete(key)
    else local.set(key, value)
  }
  for (const { key } of changes) {
    const [oldValue, newValue] = [before.get(key) ?? null, local.get(key) ?? null]
    const isOther = key === null ? Array.from(before.keys()).some((each) => !local.has(each)) : oldValue !== newValue
    if (isOther) dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue }))
  }
}
let isRoomAsked = false
const hearRoom = ({ room }) => { local.room = room ?? sizeOf(local); isRoomAsked = false }
const askRoom = () => { if (!isRoomAsked) { isRoomAsked = true; send('storage-room') } }
// The next page may already be on its way by pagehide; WebKit on phones fires only that one.
let leaving = false
const carry = () => {
  leaving = true
  window.name = JSON.stringify({
    channel: C.channel,
    room: local.room,
    local: Object.fromEntries(local),
    session: Object.fromEntries(session)
  })
}
addEventListener('beforeunload', carry)
addEventListener('pagehide', carry)
const storageOf = (items, changed) => {
  const api = {
    get length() { return items.size },
    key(index) { return Array.from(items.keys())[index] ?? null },
    getItem(key) { return items.get(String(key)) ?? null },
    setItem(key, value) {
      key = String(key); value = String(value)
      const before = items.get(key)
      const growth = before === undefined ? C.storageKeyCost + key.length + value.length : value.length - before.length
      if (growth > 0 && sizeOf(items) + growth > items.room) {
        if (items.room < C.storageLimit) askRoom()
        throw new DOMException("Setting the value of '" + key + "' exceeded the quota.", 'QuotaExceededError')
      }
      items.set(key, value); changed(key, value)
    },
    removeItem(key) { key = String(key); if (items.delete(key)) changed(key, null) },
    clear() { items.clear(); changed(null, null) }
  }
  return new Proxy(api, {
    get: (_, name) => (name in api ? api[name] : typeof name === 'string' ? items.get(name) : undefined),
    set: (_, name, value) => { api.setItem(name, value); return true },
    has: (_, name) => name in api || items.has(name),
    deleteProperty: (_, name) => { api.removeItem(name); return true },
    ownKeys: () => Array.from(items.keys()),
    getOwnPropertyDescriptor: (_, name) =>
      items.has(name) ? { value: items.get(name), writable: true, enumerable: true, configurable: true } : undefined
  })
}
const localStore = storageOf(local, (key, value) => {
  if (key === null) writes.clear()
  writes.set(key, ++written)
  send('store', { key, value })
  if (leaving) carry()
})
const sessionStore = storageOf(session, () => { if (leaving) carry() })
define(window, 'localStorage', () => localStore)
define(window, 'sessionStorage', () => sessionStore)
// As in a Feishu document: a page may set cookies, and never finds any.
define(document, 'cookie', () => '', () => {})
`
