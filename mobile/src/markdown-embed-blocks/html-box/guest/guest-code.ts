/** Code made from text, and workers: the frame's policy stops both, though not a script element. */
export const GUEST_CODE = String.raw`// —— Code made from text.
const runText = (text) => {
  let failure = null
  const note = (event) => {
    if (event.target !== window) return
    failure = event.error || new SyntaxError(event.message)
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const script = document.createElement('script')
  script.textContent = text
  addEventListener('error', note, true)
  try { root.append(script); script.remove() } finally { removeEventListener('error', note, true) }
  if (failure) throw failure
}
const evaluate = (expression) => {
  runText('window.__orcaMade = (' + expression + '\n)')
  const value = window.__orcaMade
  delete window.__orcaMade
  return value
}
const makes = (Native, opening) => {
  const make = (...parts) => evaluate(opening + ' anonymous(' + parts.slice(0, -1).join(',') + '\n) {\n' + (parts.at(-1) ?? '') + '\n}')
  const Maker = new Proxy(Native, { apply: (_, __, parts) => make(...parts), construct: (_, parts) => make(...parts) })
  Object.defineProperty(Native.prototype, 'constructor', { configurable: true, writable: true, value: Maker })
  return Maker
}
window.Function = makes(Function, 'function')
makes((async () => {}).constructor, 'async function')
window.eval = (code) => {
  if (typeof code !== 'string') return code
  try { return evaluate(code) } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    runText(code)
  }
}

// —— Workers. A frame out of sight does their work: on the page's own thread, but by the same rules.
const inWorker = () => {
  addEventListener('message', (event) => {
    event.stopImmediatePropagation()
    const port = event.ports[0], { source, imports } = event.data
    const run = (text) => {
      const script = document.createElement('script')
      script.textContent = text
      document.documentElement.append(script)
    }
    window.postMessage = (data, options) => port.postMessage({ data }, Array.isArray(options) ? options : options?.transfer || [])
    window.importScripts = (...urls) => urls.forEach((url) => {
      if (!(url in imports)) throw new DOMException('Failed to load ' + url, 'NetworkError')
      run(imports[url])
    })
    window.close = () => port.postMessage({ closed: true })
    addEventListener('error', ({ message, lineno }) => port.postMessage({ error: { message, lineno } }))
    addEventListener('unhandledrejection', ({ reason }) => port.postMessage({ error: { message: String(reason) } }))
    run(source)
  }, { once: true, capture: true })
}
window.Worker = class extends EventTarget {
  #frame = document.createElement('iframe'); #early = []; #address; #port = null; #ended = false
  onmessage = null; onerror = null; onmessageerror = null
  constructor(address) {
    super()
    this.#address = new URL(address, document.baseURI).href
    const own = ownFile(this.#address)
    this.#start(own ? own.text() : this.#textOf(this.#address)).catch((error) => this.#fail({ message: error.message }))
  }
  async #textOf(address) {
    const { status, body } = await relay(address, 'file')
    if (status >= 400) throw new Error('Failed to load ' + address)
    return new TextDecoder().decode(body)
  }
  #say(event) {
    if (typeof this['on' + event.type] === 'function') this['on' + event.type](event)
    this.dispatchEvent(event)
  }
  #fail(error) { if (!this.#ended) this.#say(new ErrorEvent('error', { filename: this.#address, ...error })) }
  async #start(text) {
    const source = await text
    if (this.#ended) return
    // importScripts answers at once, so what it names is brought beforehand.
    const names = Array.from(source.matchAll(/importScripts\(([^)]*)\)/g), ([, list]) => Array.from(list.matchAll(/["'](https?:[^"']+)["']/g), (match) => match[1])).flat()
    const imports = {}
    await Promise.all(names.map((name) => this.#textOf(name).then((code) => { imports[name] = code }, () => {})))
    if (this.#ended) return
    const { port1, port2 } = new MessageChannel()
    this.#port = port1
    port1.onmessage = ({ data }) => {
      if (data.closed) this.terminate()
      else if (data.error) this.#fail(data.error)
      else this.#say(new MessageEvent('message', { data: data.data }))
    }
    this.#frame.style.display = 'none'
    this.#frame.srcdoc = '<!doctype html><script>(' + inWorker + ')()<\/script>'
    await new Promise((loaded) => { this.#frame.onload = loaded; root.append(this.#frame) })
    if (this.#ended || !this.#frame.contentWindow) return
    this.#frame.contentWindow.postMessage({ source, imports }, '*', [port2])
    this.#early.splice(0).forEach(([data, transfer]) => this.#frame.contentWindow.postMessage(data, '*', transfer))
    this.#early = null
  }
  postMessage(data, options) {
    if (this.#ended) return
    const transfer = Array.isArray(options) ? options : options?.transfer || []
    if (this.#early) this.#early.push([data, transfer])
    else this.#frame.contentWindow?.postMessage(data, '*', transfer)
  }
  terminate() {
    this.#ended = true
    this.#early = null
    this.#port?.close()
    this.#frame.remove()
  }
}
`
