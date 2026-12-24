/** Forms that post. The frame may submit none, so the app sends them and shows the answer in the page's place. */
export const GUEST_FORMS = String.raw`// —— Forms that post, as a browser would send them.
postForm = async (form, by, url, target) => {
  const kind = ((by && by.getAttribute('formenctype')) || form.getAttribute('enctype') || '').toLowerCase()
  const fields = new FormData(form, by)
  const written = Array.from(fields, ([name, value]) => [name, typeof value === 'string' ? value : value.name])
  const body = kind === 'multipart/form-data' ? fields
    : kind === 'text/plain' ? new Blob([written.map(([name, value]) => name + '=' + value + '\r\n').join('')], { type: 'text/plain' })
    : new URLSearchParams(written)
  const request = new Request(url, { method: 'POST', body })
  // A page that stays where it is has the answer go to a frame of its own.
  const inner = target && Array.from(document.getElementsByName(target)).find((element) => element instanceof HTMLIFrameElement)
  if (inner) fetch(request).then((answer) => answer.text()).then((text) => { inner.srcdoc = text }, () => lack('silence'))
  else tell('post', { url: request.url, method: 'POST', headers: Object.fromEntries(request.headers), body: await request.arrayBuffer() })
}
`
