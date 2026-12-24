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
const snapshot = async (themeCss) => {
  const copy = root.cloneNode(true)
  const pairs = (selector) => {
    const copies = copy.querySelectorAll(selector)
    return Array.from(document.querySelectorAll(selector), (live, index) => [live, copies[index]])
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
  for (const [live, printed] of pairs('img')) {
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
  head.append(style(themeCss), style(':root{--orca-screen-unit:' + unit + 'px}'))
  for (const sheet of sheets) if (sheet) head.append(style(sheet[1].replace(/<\/style/gi, ''), sheet[0]))
  return { html: '<!doctype html>' + copy.outerHTML, width: innerWidth, height: root.clientHeight }
}
`
