export const GUEST_GROUND = String.raw`// —— What the page stands on. While its frame moves the browser draws the frame without the page, and the app
// holds this in its place.
if (!C.relayed) {
  const prefersDark = matchMedia('(prefers-color-scheme: dark)')
  const groundOf = (style) => {
    const { backgroundColor, backgroundImage } = style
    const isBlend = /^(repeating-)?(linear|radial|conic)-gradient\(/.test(backgroundImage) && !/url\(/.test(backgroundImage)
    const seesThrough = (paint) => /rgba|\//.test(paint)
    if (seesThrough(backgroundColor) && (!isBlend || seesThrough(backgroundImage) || style.backgroundRepeat !== 'repeat')) return null
    // The frame's own box takes the place of the page's, and of the window a blend may be fixed to.
    return isBlend
      ? style.background.replaceAll(' / auto', ' / ' + root.clientWidth + 'px ' + root.offsetHeight + 'px').replaceAll(' fixed ', ' scroll ')
      : backgroundColor
  }
  const isWhole = (element) => {
    const { display, visibility, opacity, filter } = getComputedStyle(element)
    if (display === 'contents') return true
    if (visibility !== 'visible' || opacity !== '1' || filter !== 'none') return false
    const { left, top, right, bottom } = element.getBoundingClientRect()
    return left <= 1 && top <= 1 && right >= root.clientWidth - 1 && bottom >= root.clientHeight - 1
  }
  const levelOf = (element) => parseInt(getComputedStyle(element).zIndex) || 0
  const groundIn = (element, depth) => {
    let ground = groundOf(getComputedStyle(element))
    if (depth === 8) return ground
    const layers = Array.from(element.children).filter(isWhole).sort((one, other) => levelOf(one) - levelOf(other))
    for (const layer of layers) ground = groundIn(layer, depth + 1) || ground
    return ground
  }
  const readGround = () => {
    const own = getComputedStyle(root)
    // What a filter makes of the colours is for the browser to say.
    if (own.filter !== 'none' || getComputedStyle(document.body).filter !== 'none') return null
    // Without a background of the root's own, the body's is that of the whole page.
    const isBare = own.backgroundImage === 'none' && own.backgroundColor === 'rgba(0, 0, 0, 0)'
    const ground = groundIn(isBare ? document.body : root, 0)
    if (ground) return ground
    // Behind a page that cannot follow the app's scheme the browser puts a ground of its own.
    const meta = document.querySelector('meta[name="color-scheme" i]')
    const wears = own.colorScheme === 'normal' ? (meta ? meta.content : '') : own.colorScheme
    const isDark = /dark/.test(wears) && (prefersDark.matches || !/light/.test(wears))
    return isDark === prefersDark.matches ? null : isDark ? '#121212' : '#fff'
  }
  let told = null, readAt = -1000, waits = false
  const look = () => {
    waits = false
    readAt = performance.now()
    const ground = document.body ? readGround() : null
    if (ground !== told) { told = ground; send('ground', { css: ground }) }
  }
  const lookAgain = () => {
    if (waits) return
    waits = true
    startTimeout(look, Math.max(100, readAt + 1000 - performance.now()))
  }
  new MutationObserver(lookAgain).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] })
  prefersDark.addEventListener('change', lookAgain)
  for (const name of ['DOMContentLoaded', 'load', 'resize', 'scroll', 'transitionend', 'animationend']) addEventListener(name, lookAgain, true)
}
`
