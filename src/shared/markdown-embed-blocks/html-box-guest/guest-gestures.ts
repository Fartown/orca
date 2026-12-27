export const GUEST_GESTURES = String.raw`// —— The pointer over this page is over the block, which the document around the frame may not see.
// Said again as it moves: neither side can count on hearing that it left.
let pointedAt = -1000
addEventListener('pointermove', (event) => {
  if (event.pointerType === 'touch' || event.timeStamp - pointedAt < 150) return
  pointedAt = event.timeStamp
  send('pointer', { over: true })
}, { capture: true, passive: true })
root.addEventListener('pointerleave', () => { pointedAt = -1000; send('pointer', { over: false }) })

// —— What the chat needs to know: the reader scrolled or pressed here, not in the transcript.
if (C.gestures) {
  const canLeave = (event) => event.composedPath().every((node) => {
    if (!(node instanceof Element) || node === root) return true
    if (!/auto|scroll/.test(getComputedStyle(node).overflowY)) return true
    const rest = node.scrollHeight - node.clientHeight
    return rest <= 1 || (event.deltaY < 0 ? node.scrollTop <= 1 : node.scrollTop >= rest - 1)
  })
  const passive = { capture: true, passive: true }
  addEventListener('wheel', (event) => {
    if (event.ctrlKey || !event.deltaY || !canLeave(event)) return
    setTimeout(() => { if (!event.defaultPrevented) send('gesture', { input: 'wheel', deltaY: event.deltaY }) }, 0)
  }, passive)
  addEventListener('touchmove', () => send('gesture', { input: 'touch' }), passive)
  addEventListener('pointerdown', (event) => { if (event.isTrusted) send('gesture', { input: 'press' }) }, passive)
}
addEventListener('keydown', (event) => {
  // The browser's own full screen has first claim on the key.
  if (event.key === 'Escape' && !event.defaultPrevented && !document.fullscreenElement) send('escape')
})

// —— Once the reader has done something here the page holds work, and is never thrown away for its memory.
let touched = false, wheeled = -1000
const keepPage = () => { if (!touched) { touched = true; send('touched') } }
const touch = (event) => { if (event.isTrusted) keepPage() }
for (const kind of ['pointerdown', 'keydown', 'input', 'drop']) addEventListener(kind, touch, { capture: true, passive: true })
addEventListener('wheel', (event) => { wheeled = event.timeStamp }, { capture: true, passive: true })
addEventListener('scroll', (event) => { if (event.timeStamp - wheeled < 500) touch(event) }, { capture: true, passive: true })
`
