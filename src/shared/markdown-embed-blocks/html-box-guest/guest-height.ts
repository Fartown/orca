export const GUEST_HEIGHT = String.raw`// —— Height. The frame is as tall as the page, so "the window's height" would mean the page's own:
// everything sized by it is held to one 16:9 screen instead, and the page never chases itself.
const themeStyle = document.getElementById('orca-html-box-theme')
const screenStyle = document.createElement('style')
// The page has a whole screen when the app gives it the window, and when it goes full screen itself.
let filling = false, spread = false
const refill = () => {
  const fills = spread || document.fullscreenElement !== null
  if (fills !== filling) { filling = fills; dispatchEvent(new Event('orca-html-box-filling')) }
}
document.addEventListener('fullscreenchange', refill)
let schedule = () => {}, pageHeight = () => root.clientHeight
let toldLoaded = false
const tellLoaded = () => { if (!toldLoaded) { toldLoaded = true; send('loaded') } }
// WebKit stops reading a page that sends itself elsewhere, even where its frame may not follow.
document.addEventListener('DOMContentLoaded', () => { if (!document.body) send('gone') })
if (C.fitted) {
  const windowHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
  const oneScreen = () => (innerWidth * 9) / 16
  define(window, 'innerHeight',
    () => (filling ? windowHeight.get.call(window) : Math.round(oneScreen())),
    (value) => define(window, 'innerHeight', () => value))
  let capped = false
  const dressScreen = () => {
    screenStyle.textContent = filling
      ? ':root{--orca-screen-unit:1vh}'
      : ':root{--orca-screen-unit:' + oneScreen() / 100 + 'px}' +
        (capped ? '' : 'html{scrollbar-width:none}html::-webkit-scrollbar{display:none}')
  }
  dressScreen()
  if (themeStyle) themeStyle.after(screenStyle)
  const units = (value) => value.replace(/(-?\d*\.?\d+)[sld]?vh\b/gi, 'calc($1 * var(--orca-screen-unit))')
  const isRoot = (selector) => { try { return root.matches(selector) } catch (_) { return false } }
  const holdStyle = (style, atRoot) => {
    for (const name of Array.from(style)) {
      const value = style.getPropertyValue(name)
      const held = atRoot && /^(min-)?height$/.test(name) && /^[\d.]+%$/.test(value)
        ? 'calc(' + parseFloat(value) + ' * var(--orca-screen-unit))'
        : units(value)
      if (held !== value) style.setProperty(name, held, style.getPropertyPriority(name))
    }
  }
  const holdRules = (rules) => {
    for (const rule of Array.from(rules)) {
      if (rule.cssRules) holdRules(rule.cssRules)
      if (rule.style) holdStyle(rule.style, Boolean(rule.selectorText) && isRoot(rule.selectorText))
    }
  }
  const heldRules = new WeakMap()
  const holdToScreen = () => {
    for (const sheet of document.styleSheets) {
      if (sheet.ownerNode === screenStyle) continue
      // Another site's sheet may be applied but not read.
      try {
        const count = sheet.cssRules.length
        if (heldRules.get(sheet) === count) continue
        heldRules.set(sheet, count)
        const text = sheet.ownerNode instanceof HTMLStyleElement ? sheet.ownerNode.textContent : ''
        if (!text || /vh\b|height\s*:\s*[\d.]+%/i.test(text)) holdRules(sheet.cssRules)
      } catch (_) {}
    }
    for (const element of document.querySelectorAll('[style*="vh"]')) holdStyle(element.style, false)
  }

  // Content placed by position adds no height to the flow, and overflows only while the frame is too short.
  const lowestPlaced = (above) => {
    let lowest = above
    const elements = document.body.getElementsByTagName('*')
    for (let index = 0; index < elements.length && index < 5000; index++) {
      const box = elements[index].getBoundingClientRect()
      if (box.bottom <= lowest || !box.width || !box.height) continue
      if (getComputedStyle(elements[index]).position !== 'absolute') continue
      let bottom = box.bottom
      for (let around = elements[index].parentElement; around && around !== document.body; around = around.parentElement) {
        if (getComputedStyle(around).overflowY !== 'visible') bottom = Math.min(bottom, around.getBoundingClientRect().bottom)
      }
      lowest = Math.max(lowest, bottom)
    }
    return lowest
  }
  pageHeight = () => {
    const body = document.body
    const flow = root.getBoundingClientRect().height
    // A page that hides its overflow is one screen by design.
    if ([root, body].some((element) => /hidden|clip/.test(getComputedStyle(element).overflowY))) return flow
    if (root.scrollHeight > root.clientHeight) return Math.max(flow, root.scrollHeight)
    return Math.max(lowestPlaced(flow), body.getBoundingClientRect().top + body.scrollHeight)
  }

  let queued = false, reported = 0, shrank = false, floor = 0, restyled = true, whole = false
  const measure = () => {
    if (!queued) return
    queued = false
    if (!document.body) return
    if (filling) { if (whole) tellLoaded(); return }
    // Half a page has half its height: the first answer waits for the scripts that build the rest.
    if (!reported && document.readyState !== 'complete' && performance.now() < 1500) return
    if (restyled) { restyled = false; holdToScreen() }
    let height = pageHeight()
    // Shrinking hid something this measure cannot see; keep the taller size until the page changes.
    if (shrank && root.scrollHeight > root.clientHeight) floor = height
    height = Math.min(C.maxHeight, Math.ceil(Math.max(height, floor, 1)))
    if (height !== reported) {
      shrank = height < reported
      reported = height
      if (height >= C.maxHeight !== capped) { capped = !capped; dressScreen() }
      send('height', { height })
    }
    if (whole) tellLoaded()
  }
  schedule = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(measure)
    // A frame out of view is never painted, and then the browser does not call back.
    setTimeout(measure, 100)
  }
  const changed = (records) => {
    if (records.every((record) => screenStyle.contains(record.target) || (themeStyle && themeStyle.contains(record.target)))) return
    floor = 0
    if (records.some((record) => record.type !== 'attributes' && (record.target instanceof HTMLStyleElement ||
      record.target.parentNode instanceof HTMLStyleElement || record.target === document.head ||
      Array.from(record.addedNodes).some((node) => node instanceof Element))) ||
      records.some((record) => record.attributeName === 'style')) restyled = true
    schedule()
  }
  new MutationObserver(changed).observe(document, { childList: true, subtree: true, characterData: true, attributes: true })
  const sizes = new ResizeObserver(schedule)
  sizes.observe(root)
  document.addEventListener('DOMContentLoaded', () => {
    if (!document.body) return
    whole = true
    sizes.observe(document.body)
    schedule()
  })
  document.addEventListener('load', () => { restyled = true; schedule() }, true)
  document.addEventListener('error', schedule, true)
  addEventListener('load', schedule)
  setTimeout(schedule, 1500)
  let width = innerWidth
  addEventListener('resize', () => {
    if (innerWidth !== width) { width = innerWidth; dressScreen() }
    schedule()
  })
  addEventListener('orca-html-box-filling', () => {
    dressScreen()
    reported = 0
    // The window changed size before its height did, by this page's reckoning.
    dispatchEvent(new Event('resize'))
    schedule()
  })
  if (document.fonts) document.fonts.ready.then(schedule)
} else {
  document.addEventListener('DOMContentLoaded', () => { requestAnimationFrame(tellLoaded); setTimeout(tellLoaded, 100) })
}
`
