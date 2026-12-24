export const GUEST_LINKS = String.raw`// —— Links open outside; the page stays where it is.
const urlOf = (address) => { try { return new URL(address, document.baseURI) } catch (_) { return null } }
const openLink = (address) => {
  const url = urlOf(address)
  if (url && isWeb(url)) send('open-link', { url: url.href })
}
// A page takes no window for a blocked one. The real one opens outside, beyond its reach; this stands
// in for it, and opens the link when the page gives it an address only later.
const openedWindow = (address) => {
  let href = address, closed = false
  const go = (next) => { href = String(next); openLink(href) }
  const place = { get href() { return href }, set href(next) { go(next) }, assign: go, replace: go, reload() {}, toString: () => href }
  const opened = {
    name: '', opener: null, document: document.implementation.createHTMLDocument(''),
    get closed() { return closed }, close() { closed = true },
    get location() { return place }, set location(next) { go(next) }
  }
  for (const name of ['focus', 'blur', 'print', 'stop', 'postMessage', 'moveTo', 'resizeTo', 'addEventListener', 'removeEventListener']) opened[name] = () => {}
  opened.window = opened.self = opened
  return opened
}
const openNatively = window.open.bind(window)
window.open = (address = '', ...rest) => {
  const url = address && urlOf(address)
  if (url && !isWeb(url) && url.protocol !== 'about:') return openNatively(url.href, ...rest) || openedWindow(url.href)
  if (address) openLink(address)
  return openedWindow(String(address))
}
const goToFragment = (fragment) => {
  let id = fragment
  try { id = decodeURIComponent(fragment) } catch (_) {}
  const target = id ? document.getElementById(id) || document.getElementsByName(id)[0] : root
  // The browser scrolls the frame alone, which has nothing to scroll; this reaches the document around it.
  if (target) target.scrollIntoView()
}
addEventListener('click', (event) => {
  if (event.defaultPrevented) return
  const anchor = event.composedPath().find((node) => node instanceof Element && node.matches('a[href], area[href]'))
  if (!anchor) return
  const href = anchor.getAttribute('href').trim()
  if (href.startsWith('#')) {
    if (document.baseURI.split('#')[0] !== location.href.split('#')[0]) {
      event.preventDefault()
      location.hash = href
    }
    setTimeout(goToFragment, 0, href.slice(1))
    return
  }
  const url = urlOf(href)
  if (url && !isWeb(url) && url.protocol !== 'about:' && url.protocol !== 'file:') return
  event.preventDefault()
  openLink(href)
})
addEventListener('submit', (event) => {
  if (event.defaultPrevented) return
  const form = event.target, by = event.submitter
  const setting = (name) => (by && by.getAttribute('form' + name)) || form.getAttribute(name) || ''
  if (/^dialog$/i.test(setting('method')) && !C.formsBlocked) return
  // Left alone, the frame would load the form's address in the page's place.
  event.preventDefault()
  if (/^https?:/i.test(setting('action')) && !/^post$/i.test(setting('method'))) {
    const url = new URL(setting('action'))
    new FormData(form).forEach((value, name) => { if (typeof value === 'string') url.searchParams.append(name, value) })
    openLink(url.href)
  }
})
if (C.formsBlocked) {
  // The phone's frame may not submit forms, and then the browser never tells the page about one.
  const submit = (form, submitter) => {
    if (form.noValidate || form.reportValidity()) {
      form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter }))
    }
  }
  HTMLFormElement.prototype.requestSubmit = function (submitter) { submit(this, submitter || null) }
  const isSubmit = (control) => /^(submit|image)$/.test(control.type)
  addEventListener('click', (event) => {
    const button = event.target instanceof Element && event.target.closest('button, input')
    if (!event.defaultPrevented && button && button.form && isSubmit(button)) submit(button.form, button)
  })
  addEventListener('keydown', (event) => {
    const field = event.target
    if (event.key === 'Enter' && !event.defaultPrevented && !event.isComposing && field instanceof HTMLInputElement &&
      field.form && !isSubmit(field) && !Array.from(field.form.elements).some(isSubmit)) submit(field.form, null)
  })
}
`
