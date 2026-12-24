import { GUEST_CLIPBOARD } from './html-box-guest/guest-clipboard'
import { GUEST_DATABASES } from './html-box-guest/guest-databases'
import { GUEST_GESTURES } from './html-box-guest/guest-gestures'
import { GUEST_HEIGHT } from './html-box-guest/guest-height'
import { GUEST_LINKS } from './html-box-guest/guest-links'
import { GUEST_REQUESTS } from './html-box-guest/guest-requests'
import { GUEST_REST } from './html-box-guest/guest-rest'
import { GUEST_SNAPSHOT } from './html-box-guest/guest-snapshot'
import { GUEST_STORAGE } from './html-box-guest/guest-storage'

const SETUP = String.raw`const C = __CONFIG__
if (document.currentScript) document.currentScript.remove()
const root = document.documentElement
const host = C.relayed ? parent.parent : parent
const send = (kind, fields) => host.postMessage(Object.assign({ orcaHtmlBox: C.channel, kind }, fields), '*')
const define = (target, name, get, set) => Object.defineProperty(target, name, { configurable: true, get, set })
const isWeb = (url) => /^https?:$/.test(url.protocol)
`

const MESSAGES = String.raw`// —— What the app says to the page.
addEventListener('message', (event) => {
  const data = event.data
  if (!data || data.orcaHtmlBox !== C.channel) return
  event.stopImmediatePropagation()
  if (data.kind === 'ping') send('ready')
  else if (data.kind === 'theme') {
    if (themeStyle) themeStyle.textContent = data.css
    root.classList.toggle('dark', data.dark)
    schedule()
  } else if (data.kind === 'stored') {
    const oldValue = data.key === null ? null : local.get(data.key) ?? null
    if (data.key === null) local.clear()
    else if (data.value === null) local.delete(data.key)
    else local.set(data.key, data.value)
    dispatchEvent(new StorageEvent('storage', { key: data.key, oldValue, newValue: data.value }))
  } else if (data.kind === 'store-refused') {
    refuse(data)
  } else if (data.kind === 'filling') {
    spread = data.on
    refill()
  } else if (data.kind === 'rest') rest(data.on)
  else if (data.kind === 'database') {
    const answer = asked.get(data.id)
    asked.delete(data.id)
    if (!answer) return
    if (data.error) answer.fail(new DOMException('The database could not be read or kept', data.error))
    else answer.done(data.kept)
  } else if (data.kind === 'database-changed') {
    if (databases) databases.changed(data.change)
  } else if (data.kind === 'database-gone') {
    if (databases) databases.gone(data)
  } else if (data.kind === 'snapshot') {
    snapshot(data.css).then((page) => send('snapshot', Object.assign({ id: data.id }, page)), () => send('snapshot', { id: data.id }))
  } else if (data.kind === 'fetched') {
    const answer = answers.get(data.id)
    answers.delete(data.id)
    if (!answer) return
    if (!data.body) return answer.reject(new TypeError('Failed to fetch'))
    answer.resolve(new Response(data.body, { headers: { 'content-type': data.type } }))
  }
}, true)
if (C.dark) root.classList.add('dark')
send('ready')
`

/**
 * Runs inside every html-box page, before anything the page brings. It gives the page what a
 * sandboxed frame lacks (storage, copying, links that leave it in place), stands still when told to
 * rest, and tells the app how tall it is. Plain script text: it is written into the page, never bundled with the app. The
 * parts share one scope, so their order matters.
 */
export const HTML_BOX_GUEST_SCRIPT = [
  "(() => {\n'use strict'",
  SETUP,
  GUEST_REST,
  GUEST_STORAGE,
  GUEST_DATABASES,
  GUEST_CLIPBOARD,
  GUEST_LINKS,
  GUEST_REQUESTS,
  GUEST_GESTURES,
  GUEST_HEIGHT,
  GUEST_SNAPSHOT,
  MESSAGES,
  '})()'
].join('\n')
