/** Pictures, scripts and style sheets the page names after it has started, and what cannot run at all. */
export const GUEST_ELEMENTS = String.raw`// —— Elements with an address on the web. Each goes without it, which its frame may not follow, until
// there is a copy of the file to give it; asked for its address, it names the one the page gave.
const given = new WeakMap(), waiting = new WeakSet(), failed = new WeakSet()
const webAddress = (value) => { const url = value && urlOf(String(value)); return url && isWeb(url) ? url.href : null }
const copies = new Map()
const copyOf = (address, as = 'file') => {
  const key = as + ' ' + address
  if (!copies.has(key)) {
    const copy = relay(address, as).then(({ status, type, body }) => {
      if (status >= 400) throw new TypeError('Failed to fetch')
      return makeUrl(new Blob([body], { type }))
    })
    copies.set(key, copy)
    copy.catch(() => copies.delete(key))
  }
  return copies.get(key)
}
const { setAttribute } = Element.prototype
// Takes over an address property; bring says whether it takes the element's new address on itself.
const addressed = ({ prototype }, name, bring) => {
  const native = Object.getOwnPropertyDescriptor(prototype, name)
  define(prototype, name,
    function () { return given.get(this) ?? (this.getAttribute('data-orca-' + name) || native.get.call(this)) },
    function (value) {
      const address = webAddress(value)
      if (address && bring(this, address)) return
      given.delete(this); waiting.delete(this)
      native.set.call(this, value)
    })
  prototype.setAttribute = function (attribute, value) {
    if (String(attribute).toLowerCase() === name) this[name] = value
    else setAttribute.call(this, attribute, value)
  }
  return (element, address) => {
    waiting.delete(element)
    for (const check of ['integrity', 'crossorigin', 'srcset']) element.removeAttribute(check)
    native.set.call(element, address)
  }
}
// The browser's own refusal of an address the parser had set, before the copy had a chance.
addEventListener('error', (event) => { if (waiting.has(event.target)) event.stopImmediatePropagation() }, true)

const onSight = new WeakMap()
const sight = new IntersectionObserver((entries) => entries.forEach(({ isIntersecting, target }) => {
  if (!isIntersecting) return
  sight.unobserve(target)
  onSight.get(target)()
}), { rootMargin: '600px' })
const bringImage = (image, address) => {
  if (given.get(image) === address && waiting.has(image)) return true
  given.set(image, address)
  waiting.add(image)
  const put = (url) => { if (given.get(image) === address) setImage(image, url) }
  const bring = () => copyOf(address).then(put, () => { failed.add(image); put(address) })
  if (image.loading === 'lazy' && image.isConnected) { onSight.set(image, bring); sight.observe(image) }
  else bring()
  return true
}
const setImage = addressed(HTMLImageElement, 'src', bringImage)
const isComplete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete').get
define(HTMLImageElement.prototype, 'complete', function () { return !waiting.has(this) && isComplete.call(this) })
const { decode } = HTMLImageElement.prototype
HTMLImageElement.prototype.decode = function () {
  return waiting.has(this) ? copyOf(given.get(this)).then(() => decode.call(this)) : decode.call(this)
}
const bestOf = (srcset) => {
  let best = null
  for (const [, address, amount, unit] of String(srcset || '').matchAll(/(\S*[^\s,])(?:\s+([\d.]+)([wx]))?\s*(?:,|$)/g)) {
    const density = unit === 'w' ? amount / innerWidth : Number(amount || 1)
    const isEnough = best && best.density >= devicePixelRatio
    if (!best || (isEnough ? density >= devicePixelRatio && density < best.density : density > best.density)) best = { address, density }
  }
  return webAddress(best && best.address)
}
const adoptImage = (image) => {
  if (failed.has(image)) return
  let address = null
  if (image.parentNode instanceof HTMLPictureElement) {
    for (const source of image.parentNode.querySelectorAll('source')) {
      const found = bestOf(source.getAttribute('srcset'))
      if (!found) continue
      if (!address && (!source.media || matchMedia(source.media).matches)) address = found
      source.remove()
    }
  }
  address = address || bestOf(image.getAttribute('srcset')) || webAddress(image.getAttribute('src'))
  if (!address) return
  image.removeAttribute('src')
  image.removeAttribute('srcset')
  bringImage(image, address)
}
const adoptDrawnImage = (image) => {
  const name = image.hasAttribute('href') ? 'href' : 'xlink:href'
  const address = webAddress(image.getAttribute(name))
  if (address) copyOf(address).then((url) => image.setAttribute(name, url), () => {})
}

// —— Scripts the page adds. One that was told not to be async runs after those before it.
const runs = new WeakSet()
let scriptsInTurn = Promise.resolve()
const runScript = (script) => {
  const address = given.get(script)
  if (!address || runs.has(script)) return
  runs.add(script)
  const run = (turn) => turn.then(() => copyOf(address)).catch(() => address).then((url) => new Promise((done) => {
    script.addEventListener('load', done, { once: true })
    script.addEventListener('error', done, { once: true })
    setScript(script, url)
  }))
  if (script.async) run(Promise.resolve())
  else scriptsInTurn = run(scriptsInTurn)
}
const setScript = addressed(HTMLScriptElement, 'src', (script, address) => {
  if (script.type && !/javascript|ecmascript|module/i.test(script.type)) return false
  given.set(script, address)
  waiting.add(script)
  copyOf(address).catch(() => {})
  if (script.isConnected) runScript(script)
  return true
})

const sheets = new WeakMap()
const bringSheet = (link) => {
  const address = given.get(link) || webAddress(link.getAttribute('href'))
  const isSheet = link.relList.contains('stylesheet') || (link.relList.contains('preload') && link.as === 'style')
  if (!address || !isSheet || !link.isConnected || sheets.get(link) === address) return
  sheets.set(link, address)
  given.set(link, address)
  waiting.add(link)
  link.removeAttribute('href')
  copyOf(address, 'style').catch(() => address).then((url) => {
    if (given.get(link) === address) setSheet(link, url)
  })
}
const setSheet = addressed(HTMLLinkElement, 'href', (link, address) => {
  given.set(link, address)
  bringSheet(link)
  return true
})

// —— Sound, film and other sites. A card in their place says so, and leads to where they do work.
const cards = new WeakMap()
const standIn = (element, address, text) => {
  const card = cards.get(element) || document.createElement('button')
  if (!card.isConnected) {
    const tall = Math.min(220, Math.max(64, element.getBoundingClientRect().height))
    card.type = 'button'
    card.style.cssText = 'all:initial;display:flex;flex-direction:column;justify-content:center;gap:4px;box-sizing:border-box;' +
      'width:100%;min-height:' + tall + 'px;margin:4px 0;padding:12px 14px;border-radius:10px;background:rgba(127,127,127,.16);' +
      'color:inherit;font:14px/1.4 system-ui,sans-serif;text-align:start;overflow-wrap:anywhere'
    card.addEventListener('click', (event) => { event.stopPropagation(); if (card.value) openLink(card.value) })
    element.style.setProperty('display', 'none', 'important')
    element.after(card)
    cards.set(element, card)
  }
  card.value = address || ''
  const says = [text, address && new URL(address).host, address && PHONE.words.open + ' ↗']
  card.replaceChildren(...says.filter(Boolean).map((line, index) => {
    const part = document.createElement('span')
    part.textContent = line
    part.style.cssText = index ? 'opacity:.7;font-size:13px' : ''
    return part
  }))
}
const adoptMedia = (media) => {
  const source = media.getAttribute('src') || media.querySelector('source[src]')?.getAttribute('src')
  if (!source || media.srcObject) return
  // A film behind the text and a sound without buttons are no loss worth a card.
  const isScenery = media instanceof HTMLVideoElement ? media.autoplay && (media.muted || media.defaultMuted) && !media.controls : !media.controls
  if (!isScenery) return standIn(media, webAddress(source), PHONE.words.media)
  const poster = webAddress(media.getAttribute('poster'))
  if (poster) copyOf(poster).then((url) => media.setAttribute('poster', url), () => {})
}
const adoptFrame = (frame) => {
  const address = webAddress(frame.getAttribute(frame instanceof HTMLObjectElement ? 'data' : 'src'))
  if (address && !frame.hasAttribute('srcdoc')) standIn(frame, address, PHONE.words.frame)
}
const { play } = HTMLMediaElement.prototype
HTMLMediaElement.prototype.play = function () {
  if (!this.srcObject && navigator.userActivation?.isActive !== false) lack('media')
  return play.call(this)
}

const adopt = (node) => {
  if (node instanceof HTMLImageElement) adoptImage(node)
  else if (node instanceof HTMLScriptElement) runScript(node)
  else if (node instanceof HTMLLinkElement) bringSheet(node)
  else if (node instanceof SVGImageElement) adoptDrawnImage(node)
  else if (node instanceof HTMLMediaElement) adoptMedia(node)
  else if (node instanceof HTMLSourceElement && node.parentNode instanceof HTMLMediaElement) adoptMedia(node.parentNode)
  else if (node instanceof HTMLIFrameElement || node instanceof HTMLEmbedElement || node instanceof HTMLObjectElement) adoptFrame(node)
}
const arrivals = new MutationObserver((records) => {
  for (const { type, target, addedNodes } of records) {
    if (type === 'attributes') { adopt(target); continue }
    for (const node of addedNodes) {
      if (!(node instanceof Element)) continue
      adopt(node)
      node.querySelectorAll('img, script, link, image, video, audio, source, iframe, embed, object').forEach(adopt)
    }
  }
})
const watch = (tree) => arrivals.observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'href', 'data', 'rel'] })
watch(document)
const { attachShadow } = Element.prototype
Element.prototype.attachShadow = function (init) {
  const shadow = attachShadow.call(this, init)
  watch(shadow)
  return shadow
}
`
