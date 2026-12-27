export const GUEST_INNER_FRAMES = String.raw`// —— Other sites inside the page. While one sticks out of the top of the window, every step of a scroll waits for it to
// draw itself anew, which one that is still loading does not: until it has loaded, and the scroll is over, it is out of sight there.
const innerFrames = document.getElementsByTagName('iframe'), watchedFrames = new WeakSet(), loadedFrames = new WeakSet()
const frameTimers = new WeakMap()
const showFrame = (frame) => {
  cutFrames.unobserve(frame)
  frame.removeAttribute('data-orca-waiting')
}
const showOnceStill = (frame) => {
  stopTimer(frameTimers.get(frame))
  if (!frame.hasAttribute('data-orca-waiting')) showFrame(frame)
  else frameTimers.set(frame, startTimeout(showFrame, 200, frame))
}
const cutFrames = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting, intersectionRect, boundingClientRect } of entries) {
    target.toggleAttribute('data-orca-waiting', !isIntersecting || intersectionRect.top > boundingClientRect.top + 1)
    if (loadedFrames.has(target)) showOnceStill(target)
  }
}, { threshold: Array.from({ length: 21 }, (_, step) => step / 20) })
// What the reader does in one is not heard out here, and no event says they went into it.
let isWatchingFocus = false
const watchFocus = () => {
  if (touched) return
  if (document.activeElement && document.activeElement.tagName === 'IFRAME') keepPage()
  else setTimeout(watchFocus, 250)
}
new MutationObserver(() => {
  if (innerFrames.length && !isWatchingFocus) {
    isWatchingFocus = true
    watchFocus()
  }
  for (const frame of innerFrames) {
    if (watchedFrames.has(frame) || !/^https?:/.test(frame.src)) continue
    watchedFrames.add(frame)
    cutFrames.observe(frame)
  }
}).observe(document, { childList: true, subtree: true })
document.addEventListener('load', ({ target }) => {
  if (!watchedFrames.has(target) || loadedFrames.has(target)) return
  loadedFrames.add(target)
  showOnceStill(target)
}, true)
`
