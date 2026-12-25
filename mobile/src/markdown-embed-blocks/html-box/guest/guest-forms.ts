/** Forms that post. The frame may submit none, so the app sends them and shows the answer in the page's place. */
export const GUEST_FORMS = String.raw`// —— Forms that post, as a browser would send them. Only the last one sent to a place is shown its answer there.
const sentTo = new WeakMap()
let told = Promise.resolve()
postForm = (form, by, url, target) => {
  const kind = ((by && by.getAttribute('formenctype')) || form.getAttribute('enctype') || '').toLowerCase()
  const fields = new FormData(form, by)
  const written = Array.from(fields, ([name, value]) => [name, typeof value === 'string' ? value : value.name])
  const body = kind === 'multipart/form-data' ? fields
    : kind === 'text/plain' ? new Blob([written.map(([name, value]) => name + '=' + value + '\r\n').join('')], { type: 'text/plain' })
    : new URLSearchParams(written)
  const request = new Request(url, { method: 'POST', body })
  // A page that stays where it is has the answer go to a frame of its own.
  const inner = target && Array.from(document.getElementsByName(target)).find((element) => element instanceof HTMLIFrameElement)
  if (inner) {
    const turn = (sentTo.get(inner) || 0) + 1
    sentTo.set(inner, turn)
    const show = (text) => { if (sentTo.get(inner) === turn) inner.srcdoc = text }
    fetch(request).then((answer) => answer.text()).then(show, () => lack('silence'))
    return
  }
  // The app goes by the order it is told in, and a body with files in it takes longer to put together.
  const before = told
  const tellApp = async (whole) => {
    await before
    tell('post', { url: request.url, method: 'POST', headers: Object.fromEntries(request.headers), body: whole })
  }
  told = request.arrayBuffer().then(tellApp, () => before)
}
`
