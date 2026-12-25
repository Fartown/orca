/** `prefers-color-scheme` as the app has it: Android's frames answer it with light, whatever the app wears. */
export const GUEST_SCHEME = String.raw`// —— Light and dark, as the app has it.
let scheme = PHONE.scheme
const ASKS_SCHEME = /\(\s*prefers-color-scheme\s*(?::\s*(dark|light)\s*)?\)/gi
const asksScheme = (query) => /prefers-color-scheme/i.test(query)
const answered = (query) => query.replace(ASKS_SCHEME, (_, which) => (!which || which.toLowerCase() === scheme ? '(min-width:0px)' : '(min-width:999999px)'))
const written = new WeakMap()
const dressMedia = (media) => {
  const query = written.get(media) ?? media.mediaText
  if (!asksScheme(query)) return
  written.set(media, query)
  const next = answered(query)
  if (media.mediaText !== next) media.mediaText = next
}
const dress = () => {
  for (const { media } of document.styleSheets) dressMedia(media)
  eachRule((rule) => { if (rule.media) dressMedia(rule.media) })
}

const nativeMatch = matchMedia.bind(window)
const lists = new Set()
window.matchMedia = (query) => {
  query = String(query)
  if (!asksScheme(query)) return nativeMatch(query)
  const list = Object.assign(new EventTarget(), { media: query, onchange: null })
  define(list, 'matches', () => nativeMatch(answered(query)).matches)
  list.addListener = (hear) => list.addEventListener('change', hear)
  list.removeListener = (hear) => list.removeEventListener('change', hear)
  lists.add({ list, matched: list.matches })
  return list
}

// The browser's own colours follow the property; a page that can wear both gets the one the app wears.
// One that stays light while the app is dark stands on white, as browsers have it.
let imposed = '', isOnWhite = false
const impose = () => {
  if (imposed && root.style.colorScheme === imposed) root.style.colorScheme = ''
  const said = getComputedStyle(root).colorScheme
  const asks = said === 'normal' ? document.querySelector('meta[name="color-scheme" i]')?.content || '' : said
  const goesDark = /dark/.test(asks)
  imposed = goesDark && /light/.test(asks) ? scheme : ''
  if (imposed) root.style.colorScheme = imposed
  const next = scheme === 'dark' && !goesDark
  if (next !== isOnWhite) tell('ground', { white: next })
  isOnWhite = next
}
const redress = () => { dress(); impose() }
document.addEventListener('DOMContentLoaded', redress)
hears.scheme = (body) => {
  scheme = body.scheme
  redress()
  for (const entry of lists) {
    const { list } = entry, { matches, media } = list
    if (matches === entry.matched) continue
    entry.matched = matches
    const event = new MediaQueryListEvent('change', { media, matches })
    if (typeof list.onchange === 'function') list.onchange(event)
    list.dispatchEvent(event)
  }
}
const isStyling = (node) => node instanceof HTMLStyleElement || node instanceof HTMLLinkElement || node instanceof HTMLMetaElement || (node instanceof Text && node.parentNode instanceof HTMLStyleElement)
new MutationObserver((records) => {
  if (records.some(({ target, addedNodes }) => target instanceof HTMLStyleElement || Array.from(addedNodes).some(isStyling))) redress()
}).observe(document, { childList: true, subtree: true })
document.addEventListener('load', ({ target }) => { if (target instanceof HTMLLinkElement) redress() }, true)
for (const name of ['insertRule', 'replaceSync']) {
  const change = CSSStyleSheet.prototype[name]
  if (change) CSSStyleSheet.prototype[name] = function (...parts) {
    const result = change.apply(this, parts)
    if (asksScheme(String(parts[0]))) dress()
    return result
  }
}
`
