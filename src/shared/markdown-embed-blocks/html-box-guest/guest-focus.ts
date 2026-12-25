export const GUEST_FOCUS = String.raw`// —— Where the reader is writing, for when the browser takes the focus from the page without their doing.
let typedIn = null, fieldLeft = null
addEventListener('focusin', (event) => { typedIn = event.composedPath()[0] }, true)
addEventListener('focusout', (event) => {
  const selection = getSelection()
  const caret = typedIn && typedIn.isContentEditable && selection.rangeCount ? selection.getRangeAt(0) : null
  fieldLeft = { field: typedIn, caret, at: event.timeStamp }
  typedIn = null
}, true)
addEventListener('blur', (event) => {
  // The whole page went out of focus with it: the reader has not left the field themselves.
  if (fieldLeft && event.timeStamp - fieldLeft.at < 100) typedIn = fieldLeft.field
})
const refocus = () => {
  if (!typedIn || !typedIn.isConnected || (document.activeElement && document.activeElement !== document.body)) return
  const { caret } = fieldLeft
  typedIn.focus({ preventScroll: true })
  if (caret) {
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(caret)
  }
}
`
