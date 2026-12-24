import type { HtmlBoxRun } from './html-box-run'
import { htmlBoxOf } from './html-box-runs'

/** Focus that moves this soon after a press moved because of it. */
const PRESSED_MS = 500

let writtenIn: HtmlBoxRun | null = null
let pressedAt = -PRESSED_MS

// A page that starts while the window is inactive is not told that the focus is in another one. When
// the reader comes back to the window, Chromium takes that for no focus at all and gives it to the
// document: what they type goes nowhere. The page they were in gets it back.
window.addEventListener('pointerdown', () => (pressedAt = performance.now()), true)
window.addEventListener('blur', () => (writtenIn = htmlBoxOf(document.activeElement)))
window.addEventListener('focus', () => {
  const run = writtenIn
  writtenIn = null
  if (!run || performance.now() - pressedAt < PRESSED_MS) {
    return
  }
  window.setTimeout(() => {
    const { activeElement, body } = document
    const isNowhere = activeElement === body || activeElement === run.frame
    if (isNowhere && writtenIn === null && run.holder) {
      run.refocus()
    }
  })
})
