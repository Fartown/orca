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
// The browser keeps a file from another address only when the address says it is one, and would go there otherwise.
const saveFile = async (url, name) => {
  try {
    const answer = await fetch(url)
    if (!answer.ok) throw new Error(answer.statusText)
    const file = document.createElement('a')
    file.href = URL.createObjectURL(await answer.blob())
    file.download = name || decodeURIComponent(url.pathname.split('/').pop()) || 'download'
    file.click()
    setTimeout(URL.revokeObjectURL, 60000, file.href)
  } catch (_) { openLink(url.href) }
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
  if (url && isWeb(url) && anchor.hasAttribute('download')) saveFile(url, anchor.getAttribute('download'))
  else openLink(href)
})
// —— Forms. One that asks opens the answer outside, like a link. The answer to one that posts takes the
// page's place, as in a browser, and the app has the way back. Says whether the browser is to send it.
let postForm = () => {}
const sendForm = (form, by) => {
  const setting = (name) => (by && by.getAttribute('form' + name)) || form.getAttribute(name) || ''
  const url = urlOf(setting('action')), posts = /^post$/i.test(setting('method')), target = setting('target')
  if (!url || !isWeb(url)) return false
  if (posts && C.formsBlocked) {
    postForm(form, by, url, target)
    return false
  }
  if (target && !target.startsWith('_') && document.getElementsByName(target).length) return true
  if (!posts) {
    new FormData(form, by).forEach((value, name) => { if (typeof value === 'string') url.searchParams.append(name, value) })
    openLink(url.href)
    return false
  }
  form.target = '_self'
  if (by) by.removeAttribute('formtarget')
  send('posted')
  return true
}
addEventListener('submit', (event) => {
  if (event.defaultPrevented) return
  const form = event.target, by = event.submitter
  const method = (by && by.getAttribute('formmethod')) || form.getAttribute('method') || ''
  if (/^dialog$/i.test(method) && !C.formsBlocked) return
  if (!sendForm(form, by)) event.preventDefault()
})
const submitNow = HTMLFormElement.prototype.submit
HTMLFormElement.prototype.submit = function () { if (sendForm(this, null)) submitNow.call(this) }
if (C.formsBlocked) {
  // The phone's frame may not submit forms. Some browsers then tell the page of no submission and some
  // still do, so each is taken from the browser and announced here, once.
  const submit = (event, form, submitter) => {
    if (event) event.preventDefault()
    if (form.noValidate || form.reportValidity()) {
      form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter }))
    }
  }
  HTMLFormElement.prototype.requestSubmit = function (submitter) { submit(null, this, submitter || null) }
  const isSubmit = (control) => /^(submit|image)$/.test(control.type)
  addEventListener('click', (event) => {
    const button = event.target instanceof Element && event.target.closest('button, input')
    if (!event.defaultPrevented && button && button.form && isSubmit(button)) submit(event, button.form, button)
  })
  addEventListener('keydown', (event) => {
    const field = event.target
    if (event.key === 'Enter' && !event.defaultPrevented && !event.isComposing && field instanceof HTMLInputElement &&
      field.form && !isSubmit(field) && !Array.from(field.form.elements).some(isSubmit)) submit(event, field.form, null)
  })
}
`
