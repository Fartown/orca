export const GUEST_REQUESTS = String.raw`// —— Requests. The phone's shell has no network of its own; the computer fetches for it.
const answers = new Map()
if (C.fetchThroughHost) {
  let asked = 0
  window.fetch = (input, init) => new Promise((resolve, reject) => {
    const request = new Request(input, init)
    if (request.method !== 'GET' || !/^https?:/i.test(request.url)) {
      throw new TypeError('Failed to fetch')
    }
    const id = ++asked
    answers.set(id, { resolve, reject })
    request.signal.addEventListener('abort', () => {
      if (answers.delete(id)) reject(new DOMException('The request was aborted.', 'AbortError'))
    })
    send('fetch', { id, url: request.url })
  })
  // Libraries that look for it fall back to fetch.
  window.XMLHttpRequest = undefined
}
`
