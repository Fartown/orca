export const GUEST_REST = String.raw`// —— Rest. A browser stops painting a page that is out of sight but keeps its timers running. The app
// tells a page far from the reader to rest: its timers stand still too, and run on when it is back.
let resting = false
const timers = new Map(), late = []
const startTimeout = setTimeout.bind(window), startInterval = setInterval.bind(window), startFrame = requestAnimationFrame.bind(window)
const stopTimer = clearTimeout.bind(window), stopFrame = cancelAnimationFrame.bind(window)
const keepTimer = (repeats, run, delay) => {
  const timer = { repeats, run }
  let id = 0
  const due = () => {
    if (resting) { late.push(id); return }
    if (!repeats) timers.delete(id)
    run()
  }
  timer.start = () => { timer.at = (repeats ? startInterval : startTimeout)(due, delay) }
  timer.start()
  id = timer.at
  timers.set(id, timer)
  if (repeats && resting) stopTimer(id)
  return id
}
const dropTimer = (id) => {
  const timer = timers.get(Number(id))
  if (!timer) return
  timers.delete(Number(id))
  stopTimer(timer.at)
}
const task = (handler, args) => (typeof handler === 'function' ? () => handler.apply(window, args) : () => (0, eval)(String(handler)))
window.setTimeout = (handler, delay, ...args) => keepTimer(false, task(handler, args), delay)
window.setInterval = (handler, delay, ...args) => keepTimer(true, task(handler, args), delay)
window.clearTimeout = window.clearInterval = dropTimer
// Frames have numbers of their own, which could name one of the timers above.
const frames = new Map(), missed = new Set()
const runFrame = (id, now) => {
  const handler = frames.get(id)
  if (!handler) return
  if (resting) { missed.add(id); return }
  frames.delete(id)
  handler(now)
}
window.requestAnimationFrame = (handler) => {
  const id = startFrame((now) => runFrame(id, now))
  frames.set(id, handler)
  return id
}
window.cancelAnimationFrame = (id) => { frames.delete(id); stopFrame(id) }
const seenHidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden').get
define(document, 'hidden', () => resting || seenHidden.call(document))
define(document, 'visibilityState', () => (document.hidden ? 'hidden' : 'visible'))
const rest = (on) => {
  if (on === resting) return
  if (on) {
    resting = true
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    timers.forEach((timer) => { if (timer.repeats) stopTimer(timer.at) })
    return
  }
  resting = false
  timers.forEach((timer) => { if (timer.repeats) timer.start() })
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  for (const id of late.splice(0)) {
    const timer = timers.get(id)
    if (!timer || timer.repeats) continue
    timers.delete(id)
    try { timer.run() } catch (error) { reportError(error) }
  }
  missed.forEach((id) => startFrame((now) => runFrame(id, now)))
  missed.clear()
}
`
