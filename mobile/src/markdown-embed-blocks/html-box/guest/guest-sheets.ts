/** Pictures and fonts named in style sheets, brought once the page turns out to need them. */
export const GUEST_SHEETS = String.raw`// —— What style sheets name. The browser asks for a picture or a font only when something shows it, and
// says which address it was not allowed to follow; that one is brought.
const CSS_ADDRESS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/g
const addressIn = ([, double, single, bare]) => (webAddress(double ?? single ?? bare) || '').split('#')[0]
const eachRule = (visit) => {
  const walk = (rules) => { for (const rule of rules) { visit(rule); if (rule.cssRules) walk(rule.cssRules) } }
  for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
    try { walk(sheet.cssRules) } catch (_) {}
  }
}
const stylesNaming = (address) => {
  const styles = []
  const look = (style) => {
    if (style.cssText.includes('url(') && Array.from(style.cssText.matchAll(CSS_ADDRESS), addressIn).includes(address)) styles.push(style)
  }
  eachRule((rule) => { if (rule.style && !(rule instanceof CSSFontFaceRule)) look(rule.style) })
  document.querySelectorAll('[style*="url("]').forEach((element) => look(element.style))
  return styles
}
const paint = async (address) => {
  if (!stylesNaming(address).length) return
  const url = await copyOf(address)
  for (const style of stylesNaming(address)) {
    style.cssText = style.cssText.replace(CSS_ADDRESS, (...match) => (addressIn(match) === address ? 'url("' + url + '")' : match[0]))
  }
}

// A font is refused as soon as a sheet names it, needed or not. A stand-in with nothing in it tells which
// are: the browser opens only those it is about to write with, and fails. Each has an address of its own,
// for WebKit calls all fonts from one that failed bad.
const FONT_TRAITS = { weight: 'font-weight', style: 'font-style', stretch: 'font-stretch', unicodeRange: 'unicode-range', display: 'font-display', featureSettings: 'font-feature-settings' }
const refusedFonts = new Set(), knownFonts = new Set(), idleFonts = new Map()
const comingFonts = []
const nameFonts = () => eachRule((rule) => {
  if (!(rule instanceof CSSFontFaceRule)) return
  const read = (name) => rule.style.getPropertyValue(name).trim()
  const sources = Array.from(read('src').matchAll(CSS_ADDRESS), addressIn).filter(Boolean)
  const traits = Object.fromEntries(Object.entries(FONT_TRAITS).map(([trait, name]) => [trait, read(name)]).filter(([, value]) => value))
  const family = read('font-family').replace(/^(["'])(.*)\1$/, '$2')
  const key = JSON.stringify([family, sources, traits])
  if (knownFonts.has(key) || !sources.some((source) => refusedFonts.has(source))) return
  knownFonts.add(key)
  const standIn = new FontFace(family, 'url(' + makeUrl(new Blob([key], { type: 'font/woff2' })) + ')', traits)
  document.fonts.add(standIn)
  idleFonts.set(standIn, { family, sources, traits })
})
const bringFont = async ({ family, sources, traits }) => {
  for (const source of sources) {
    try {
      const { status, body } = await relay(source, 'file')
      if (status >= 400) continue
      const font = new FontFace(family, body, traits)
      await font.load()
      document.fonts.add(font)
      return schedule()
    } catch (_) {}
  }
}
const findFonts = () => idleFonts.forEach((font, standIn) => {
  if (standIn.status !== 'error') return
  idleFonts.delete(standIn)
  comingFonts.push(bringFont(font))
})
document.fonts.addEventListener('loadingerror', findFonts)
// WebKit tells no one that a font failed.
setInterval(findFonts, 250)
const loadFonts = document.fonts.load.bind(document.fonts)
document.fonts.load = (...parts) => loadFonts(...parts).catch(async () => {
  findFonts()
  await Promise.all(comingFonts)
  return loadFonts(...parts)
})
let naming = 0
document.addEventListener('securitypolicyviolation', ({ blockedURI, effectiveDirective }) => {
  const address = (webAddress(blockedURI) || '').split('#')[0]
  if (!address) return
  if (effectiveDirective === 'font-src') {
    refusedFonts.add(address)
    if (!naming) naming = setTimeout(() => { naming = 0; nameFonts() }, 0)
  }
  else if (effectiveDirective === 'img-src') paint(address).then(schedule, () => {})
}, true)
`
