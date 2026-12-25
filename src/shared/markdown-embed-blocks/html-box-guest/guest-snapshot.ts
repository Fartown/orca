export const GUEST_SNAPSHOT = String.raw`// —— The page as it stands, without scripts, for printing.
const absolute = (css, base) => css.replace(/url\(\s*(['"]?)(?!data:|blob:|https?:|#)([^'")]+)\1\s*\)/g, (whole, quote, address) => {
  try { return 'url("' + new URL(address, base).href + '")' } catch (_) { return whole }
})
const sheetText = async (sheet) => {
  try { return Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n') } catch (_) {}
  try { return absolute(await (await fetch(sheet.href)).text(), sheet.href) } catch (_) { return '' }
}
const dataUrl = (blob) => new Promise((resolve) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.readAsDataURL(blob)
})
// Charts draw themselves in, and numbers count up, for a second or two after a page has started or changed
// its colours: in frames, which come late when many pages start at once, and never to one that is out of view.
const drawnIn = () => new Promise((resolve) => {
  let drawn = 0, from = 0, late = false
  const next = () => {
    if (late) return
    const now = performance.now()
    if (document.readyState === 'complete') { drawn++; from ||= now }
    for (const id of Array.from(frames.keys())) try { runFrame(id, now) } catch (error) { reportError(error) }
    if (drawn < 90 || now - from < 2000) startTimeout(next, 16)
    else resolve()
  }
  next()
  startTimeout(() => { late = true; resolve() }, 6000)
})
// Nothing on paper can be scrolled there, so what is scrolled starts out so.
const holdScrolled = (live, printed) => {
  const isRoot = live === document.scrollingElement
  const box = isRoot ? document.body : live
  const style = getComputedStyle(box)
  let top = live.scrollTop, left = live.scrollLeft
  if (isRoot && style.position !== 'static') {
    const { top: above, left: before } = box.getBoundingClientRect()
    top -= above + scrollY + box.clientTop
    left -= before + scrollX + box.clientLeft
  } else if (!isRoot && style.position === 'static') printed.style.position = 'relative'
  const mark = document.createElement('i')
  mark.style.cssText = 'all:initial;position:absolute;scroll-initial-target:nearest;top:' + top + 'px;left:' + left + 'px;width:' +
    live.clientWidth + 'px;height:' + live.clientHeight + 'px'
  ;(isRoot ? printed.querySelector('body') : printed).append(mark)
}
const snapshot = async (themeCss) => {
  const copy = root.cloneNode(true)
  const pairs = (selector) => {
    const copies = copy.querySelectorAll(selector)
    return Array.from(root.querySelectorAll(selector), (live, index) => [live, copies[index]])
  }
  // Before a canvas becomes one more picture in the copy.
  const images = pairs('img')
  const scrolled = [[root, copy], ...pairs('*')].filter(([live]) =>
    (live.scrollTop || live.scrollLeft) && !/^(textarea|input|select)$/.test(live.localName))
  for (const element of copy.querySelectorAll('*')) {
    for (const name of element.getAttributeNames()) if (/^on/i.test(name)) element.removeAttribute(name)
  }
  const sheets = await Promise.all(Array.from(document.styleSheets, async (sheet) =>
    sheet.ownerNode === screenStyle || sheet.ownerNode === themeStyle ? '' : [sheet.media.mediaText, await sheetText(sheet)]))
  for (const [live, printed] of pairs('canvas')) {
    const picture = document.createElement('img')
    try { picture.src = live.toDataURL() } catch (_) { continue }
    picture.style.cssText = printed.style.cssText
    picture.className = printed.className
    picture.style.width = live.offsetWidth + 'px'
    picture.style.height = live.offsetHeight + 'px'
    printed.replaceWith(picture)
  }
  for (const [live, printed] of pairs('input, textarea, option')) {
    if (live.localName === 'textarea') printed.textContent = live.value
    else if (live.localName === 'option') printed.toggleAttribute('selected', live.selected)
    else if (/^(checkbox|radio)$/.test(live.type)) printed.toggleAttribute('checked', live.checked)
    else if (live.type !== 'file') printed.setAttribute('value', live.value)
  }
  for (const [live, printed] of images) {
    printed.removeAttribute('loading')
    if (!/^blob:/.test(live.currentSrc)) { if (live.currentSrc) printed.src = live.currentSrc; continue }
    try { printed.src = await dataUrl(await (await fetch(live.currentSrc)).blob()) } catch (_) {}
  }
  for (const gone of copy.querySelectorAll('script, style, link, base, noscript, iframe, meta[http-equiv]')) gone.remove()
  const style = (text, media) => {
    const element = document.createElement('style')
    element.textContent = text
    if (media) element.media = media
    return element
  }
  for (const [live, printed] of scrolled) holdScrolled(live, printed)
  const head = copy.querySelector('head') || copy
  const unit = filling ? innerHeight / 100 : (innerWidth * 9) / 1600
  // What fades in would be caught before it has.
  const still = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}'
  head.append(style(themeCss), style(':root{--orca-screen-unit:' + unit + 'px}' + still))
  for (const sheet of sheets) if (sheet) head.append(style(sheet[1].replace(/<\/style/gi, ''), sheet[0]))
  return { html: '<!doctype html>' + copy.outerHTML, width: innerWidth, height: Math.min(C.maxHeight, Math.ceil(pageHeight())) }
}
`
