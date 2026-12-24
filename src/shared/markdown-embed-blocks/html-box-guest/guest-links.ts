export const GUEST_LINKS = String.raw`// —— Links open outside; the page stays where it is.
const openLink = (address) => {
  let url = null
  try { url = new URL(address, document.baseURI) } catch (_) {}
  if (url && isWeb(url)) send('open-link', { url: url.href })
}
window.open = (address) => { openLink(address); return null }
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
  let url = null
  try { url = new URL(href, document.baseURI) } catch (_) {}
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
