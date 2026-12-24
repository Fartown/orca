export const GUEST_GESTURES = String.raw`// —— What the chat needs to know: the reader scrolled or pressed here, not in the transcript.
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
  if (event.key === 'Escape' && !event.defaultPrevented) send('escape')
})
`
