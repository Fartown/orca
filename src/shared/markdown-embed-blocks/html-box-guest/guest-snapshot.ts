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
// Charts draw themselves in, and numbers count up, for a second or two after a page has started: in
// frames of its own, which come late when many pages start at once.
const drawnIn = () => new Promise((resolve) => {
  let frames = 0, from = 0
  const next = (now) => {
    if (document.readyState === 'complete') { frames++; from ||= now }
    if (frames < 90 || now - from < 2000) startFrame(next)
    else resolve()
  }
  startFrame(next)
  startTimeout(resolve, 6000)
})
const snapshot = async (themeCss) => {
  const copy = root.cloneNode(true)
  const pairs = (selector) => {
    const copies = copy.querySelectorAll(selector)
    return Array.from(document.querySelectorAll(selector), (live, index) => [live, copies[index]])
  }
  // Before a canvas becomes one more picture in the copy.
  const images = pairs('img')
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
  const head = copy.querySelector('head') || copy
  const unit = filling ? innerHeight / 100 : (innerWidth * 9) / 1600
  // What fades in would be caught before it has.
  const still = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}'
  head.append(style(themeCss), style(':root{--orca-screen-unit:' + unit + 'px}' + still))
  for (const sheet of sheets) if (sheet) head.append(style(sheet[1].replace(/<\/style/gi, ''), sheet[0]))
  return { html: '<!doctype html>' + copy.outerHTML, width: innerWidth, height: Math.min(C.maxHeight, Math.ceil(pageHeight())) }
}
`
