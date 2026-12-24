/** fetch, XMLHttpRequest and files the page made itself: its frame may connect to nothing. */
export const GUEST_FILES = String.raw`// —— What the app is asked, and what it answers.
const tell = (what, fields) => send('extra', { body: Object.assign({ what }, fields) })
const hears = {}
extras.push((body) => { if (hears[body.what]) hears[body.what](body) })

// The frame takes no <base> from the web, yet addresses in the page start from it all the same.
const startOf = Object.getOwnPropertyDescriptor(Node.prototype, 'baseURI').get
define(document, 'baseURI', () => {
  const base = document.querySelector('base[href]')
  return base && /^https?:/i.test(base.getAttribute('href')) ? base.getAttribute('href') : startOf.call(document)
})

// —— Files. The computer fetches what the page names.
const wanted = new Map()
let wants = 0
const relay = (url, as, headers, signal, more) => new Promise((done, fail) => {
  const id = ++wants
  const stop = () => { wanted.delete(id); fail(signal.reason) }
  if (signal && signal.aborted) return stop()
  if (signal) signal.addEventListener('abort', stop)
  wanted.set(id, { done, fail })
  tell('fetch', Object.assign({ id, url, as, headers: headers || {} }, more))
})
hears.fetched = ({ id, answer }) => {
  const want = wanted.get(id)
  wanted.delete(id)
  if (!want) return
  if (answer) want.done(answer)
  else want.fail(new TypeError('Failed to fetch'))
}

const made = new Map()
const makeUrl = URL.createObjectURL.bind(URL), dropUrl = URL.revokeObjectURL.bind(URL)
URL.createObjectURL = (object) => {
  const url = makeUrl(object)
  if (object instanceof Blob) made.set(url, object)
  return url
}
URL.revokeObjectURL = (url) => { made.delete(String(url)); dropUrl(url) }
// The file behind an address the page holds itself; null for any other.
const ownFile = (address) => {
  if (address.startsWith('blob:')) return made.get(address.split('#')[0]) || null
  const parts = /^data:([^,]*?)(;base64)?,([^]*)$/i.exec(address)
  if (!parts) return null
  const text = decodeURIComponent(parts[3])
  return new Blob([parts[2] ? Uint8Array.from(atob(text), (char) => char.charCodeAt(0)) : text], { type: parts[1] || 'text/plain' })
}

const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE']
window.fetch = async (input, init) => {
  const request = new Request(input instanceof Request ? input : urlOf(String(input)) || input, init)
  const { method, url, signal } = request
  const reads = method === 'GET' || method === 'HEAD'
  if (!isWeb(new URL(url))) {
    const file = reads ? ownFile(url) : null
    if (!file) throw new TypeError('Failed to fetch')
    return new Response(file, { headers: { 'content-type': file.type } })
  }
  if (!reads && !WRITES.includes(method)) throw new TypeError('Failed to fetch')
  const sent = reads ? null : { method, body: await request.arrayBuffer() }
  const { status, type, url: from, body } = await relay(url, reads ? 'data' : 'send', Object.fromEntries(request.headers), signal, sent)
  const empty = method === 'HEAD' || [204, 205, 304].includes(status)
  const answer = new Response(empty ? null : body, { status, headers: { 'content-type': type } })
  define(answer, 'url', () => from)
  return answer
}

navigator.sendBeacon = (url, body) => { fetch(url, { method: 'POST', body }).catch(() => {}); return true }

const progress = (target, name, loaded = 0) => {
  const event = new ProgressEvent(name, { lengthComputable: loaded > 0, loaded, total: loaded })
  if (typeof target['on' + name] === 'function') target['on' + name](event)
  target.dispatchEvent(event)
}
class PageRequest extends EventTarget {
  #method = 'GET'; #url = ''; #headers = {}; #type = ''; #running = null; #overridden = ''
  readyState = 0; status = 0; statusText = ''; responseURL = ''; response = ''; responseText = ''; responseXML = null
  responseType = ''; timeout = 0; withCredentials = false; upload = new EventTarget()
  #say(name, loaded) { progress(this, name, loaded) }
  #reach(state) { this.readyState = state; this.#say('readystatechange') }
  open(method, url) {
    this.abort()
    this.#method = String(method).toUpperCase()
    this.#url = new URL(url, document.baseURI).href
    this.#headers = {}
    this.#reach(1)
  }
  setRequestHeader(name, value) { this.#headers[name] = String(value) }
  overrideMimeType(type) { this.#overridden = type }
  getResponseHeader(name) { return this.readyState > 1 && /^content-type$/i.test(name) ? this.#type || null : null }
  getAllResponseHeaders() { return this.readyState > 1 && this.#type ? 'content-type: ' + this.#type + '\r\n' : '' }
  abort() {
    const running = this.#running
    this.#running = null
    if (!running) return
    running.abort()
    this.readyState = 0
    this.#say('abort')
  }
  async send(body) {
    const running = this.#running = new AbortController()
    let late = false
    const timer = this.timeout > 0 ? setTimeout(() => { late = true; running.abort() }, this.timeout) : 0
    const reads = this.#method === 'GET' || this.#method === 'HEAD'
    const sent = body instanceof Document ? new XMLSerializer().serializeToString(body) : body
    try {
      const answer = await fetch(this.#url, { method: this.#method, headers: this.#headers, body: reads ? undefined : sent, signal: running.signal })
      const bytes = await answer.arrayBuffer()
      if (this.#running !== running) return
      if (!reads && sent) for (const name of ['loadstart', 'progress', 'load', 'loadend']) progress(this.upload, name, sent.size || sent.byteLength || sent.length || 1)
      this.#type = this.#overridden || answer.headers.get('content-type') || ''
      this.status = answer.status; this.statusText = answer.statusText; this.responseURL = answer.url
      this.#reach(2)
      const text = () => new TextDecoder().decode(bytes)
      if (this.responseType === 'arraybuffer') this.response = bytes
      else if (this.responseType === 'blob') this.response = new Blob([bytes], { type: this.#type })
      else if (this.responseType === 'json') { try { this.response = JSON.parse(text()) } catch (_) { this.response = null } }
      else {
        const asXml = this.responseType === 'document' || /xml/.test(this.#type)
        if (this.responseType !== 'document') this.response = this.responseText = text()
        if (asXml) this.responseXML = new DOMParser().parseFromString(text(), /html/.test(this.#type) ? 'text/html' : 'text/xml')
        if (this.responseType === 'document') this.response = this.responseXML
      }
      this.#reach(3); this.#reach(4)
      this.#say('load', bytes.byteLength)
    } catch (_) {
      if (this.#running !== running) return
      this.#reach(4)
      this.#say(late ? 'timeout' : 'error')
    } finally {
      clearTimeout(timer)
    }
    if (this.#running === running) { this.#running = null; this.#say('loadend') }
  }
}
for (const [state, name] of ['UNSENT', 'OPENED', 'HEADERS_RECEIVED', 'LOADING', 'DONE'].entries()) {
  PageRequest[name] = PageRequest.prototype[name] = state
}
window.XMLHttpRequest = PageRequest
`
