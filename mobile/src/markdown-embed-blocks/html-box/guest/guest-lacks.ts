/** What the page wants of the reader or the phone that a frame cannot give: the app says or does it. */
export const GUEST_LACKS = String.raw`// —— What the frame cannot do is done by the app, or said where the reader sees it.
const lack = (name, text = '') => tell('lack', { name, text })
window.alert = (text = '') => lack('said', String(text))
window.prompt = (text = '') => { lack('prompt', String(text)); return null }
// A question cannot hold the page up for an answer, so the reader answers by doing the same again.
let presses = 0
const press = (event) => { if (event.isTrusted && !event.repeat) presses += 1 }
for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, press, { capture: true, passive: true })
let question = null, questionAt = 0, questionPress = 0
window.confirm = (text = '') => {
  const isAnswer = question === String(text) && presses > questionPress && performance.now() - questionAt < 10000
  question = isAnswer ? null : String(text)
  questionAt = performance.now(); questionPress = presses
  if (!isAnswer) lack('confirm', question)
  return isAnswer
}
window.print = () => lack('other')
// A line held open to a site is nothing the computer could pass on.
let toldOfLines = false
const tellOfLines = () => {
  if (!toldOfLines) lack('other')
  toldOfLines = true
}
document.addEventListener('securitypolicyviolation', ({ effectiveDirective }) => {
  if (effectiveDirective === 'connect-src') tellOfLines()
})
// The app's shell takes WebSocket and the like away for good: the error it makes is all there is to notice.
const { TypeError: Thrown } = window
window.TypeError = new Proxy(Thrown, {
  construct(_, parts, made) {
    if (parts[0] === 'Network access is disabled') tellOfLines()
    return Reflect.construct(Thrown, parts, made)
  }
})
Object.defineProperty(Thrown.prototype, 'constructor', { configurable: true, writable: true, value: window.TypeError })

const hand = async (address, name) => {
  const file = ownFile(address)
  if (file) tell('file', { name: name || 'download', type: file.type, body: await file.arrayBuffer() })
}
const isOwn = (anchor) => anchor.hasAttribute('download') && /^(?:blob|data):/i.test(anchor.href)
addEventListener('click', (event) => {
  const anchor = event.composedPath().find((node) => node instanceof HTMLAnchorElement)
  if (event.defaultPrevented || !anchor || !isOwn(anchor)) return
  event.preventDefault()
  hand(anchor.href, anchor.download)
})
const { click } = HTMLElement.prototype
HTMLAnchorElement.prototype.click = function () {
  if (this.isConnected) click.call(this)
  else if (isOwn(this)) hand(this.href, this.download)
  else if (this.href) openLink(this.href)
}

// WebKit scrolls no further than the frame, which is as tall as the page; the app scrolls the document.
if (/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Android/.test(navigator.userAgent)) {
  const { scrollIntoView } = Element.prototype
  Element.prototype.scrollIntoView = function (options) {
    scrollIntoView.call(this, options)
    const { top, bottom } = this.getBoundingClientRect()
    const at = options === false ? 'end' : options?.block || 'start'
    if (C.fitted && !filling) tell('reveal', { top, bottom, at })
  }
}

// Full screen is the app's to give, and holds the page rather than the one element.
let screenOf = null
define(document, 'fullscreenEnabled', () => true)
define(document, 'fullscreenElement', () => (spread ? screenOf : null))
Element.prototype.requestFullscreen = Element.prototype.webkitRequestFullscreen = async function () {
  screenOf = this
  tell('fill', { on: true })
}
document.exitFullscreen = document.webkitExitFullscreen = async () => tell('fill', { on: false })
addEventListener('orca-html-box-filling', () => {
  if (!spread) screenOf = null
  document.dispatchEvent(new Event('fullscreenchange', { bubbles: true }))
})
`
