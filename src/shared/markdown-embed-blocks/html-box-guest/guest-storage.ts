export const GUEST_STORAGE = String.raw`// —— Storage. The frame has no origin of its own, so the browser refuses it all three kinds.
// A page that reloads itself starts over from its first storage, unless its window carries the rest.
let kept = null
try { kept = JSON.parse(window.name) } catch (_) {}
if (!kept || kept.channel !== C.channel) kept = { local: C.storage, session: {}, cookies: {} }
const local = new Map(Object.entries(kept.local))
const session = new Map(Object.entries(kept.session))
const cookies = new Map(Object.entries(kept.cookies))
// The next page may already be on its way by pagehide; WebKit on phones fires only that one.
let leaving = false
const carry = () => {
  leaving = true
  window.name = JSON.stringify({
    channel: C.channel,
    local: Object.fromEntries(local),
    session: Object.fromEntries(session),
    cookies: Object.fromEntries(cookies)
  })
}
addEventListener('beforeunload', carry)
addEventListener('pagehide', carry)
const storageOf = (items, changed) => {
  const used = () => { let total = 0; items.forEach((value, key) => { total += key.length + value.length }); return total }
  const api = {
    get length() { return items.size },
    key(index) { return Array.from(items.keys())[index] ?? null },
    getItem(key) { return items.get(String(key)) ?? null },
    setItem(key, value) {
      key = String(key); value = String(value)
      const before = items.get(key)
      const growth = before === undefined ? key.length + value.length : value.length - before.length
      if (growth > 0 && used() + growth > C.storageLimit) {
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
const localStore = storageOf(local, (key, value) => { send('store', { key, value }); if (leaving) carry() })
const sessionStore = storageOf(session, () => { if (leaving) carry() })
define(window, 'localStorage', () => localStore)
define(window, 'sessionStorage', () => sessionStore)
define(document, 'cookie',
  () => Array.from(cookies, ([name, value]) => name + '=' + value).join('; '),
  (text) => {
    const parts = String(text).split(';'), pair = parts[0], at = pair.indexOf('=')
    const name = pair.slice(0, at < 0 ? 0 : at).trim(), value = pair.slice(at + 1).trim()
    const gone = parts.slice(1).some((part) => {
      const [key, setting] = part.split('=').map((side) => side.trim())
      return /^max-age$/i.test(key) ? Number(setting) <= 0 : /^expires$/i.test(key) && Date.parse(setting) <= Date.now()
    })
    if (gone) cookies.delete(name)
    else cookies.set(name, value)
  }
)
`
