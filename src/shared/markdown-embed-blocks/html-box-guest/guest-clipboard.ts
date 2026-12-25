export const GUEST_CLIPBOARD = String.raw`// —— Copying. The app refuses frames the clipboard permission; a copy during a click needs none.
const copyNow = (texts) => {
  let copied = false
  const fill = (event) => {
    event.preventDefault(); event.stopImmediatePropagation()
    texts.forEach(([type, text]) => event.clipboardData.setData(type, text))
    copied = true
  }
  // WebKit copies nothing unless something is selected.
  const mark = document.createElement('span')
  mark.textContent = '.'
  mark.style.cssText = 'all:initial;position:fixed;top:0;left:0;opacity:0;user-select:text;-webkit-user-select:text'
  root.append(mark)
  const selection = getSelection()
  const before = []
  for (let index = 0; index < selection.rangeCount; index++) before.push(selection.getRangeAt(index))
  selection.removeAllRanges()
  const range = document.createRange()
  range.selectNodeContents(mark)
  selection.addRange(range)
  addEventListener('copy', fill, true)
  try { document.execCommand('copy') } finally {
    removeEventListener('copy', fill, true)
    selection.removeAllRanges()
    before.forEach((range) => selection.addRange(range))
    mark.remove()
  }
  if (!copied) throw new DOMException('Copying is allowed during a click.', 'NotAllowedError')
}
const refuseReading = async () => { throw new DOMException('Reading the clipboard is not allowed.', 'NotAllowedError') }
const clipboard = {
  writeText: async (text) => copyNow([['text/plain', String(text)]]),
  write: async (items) => {
    const texts = []
    for (const item of items) for (const type of item.types) {
      if (type.startsWith('text/')) texts.push([type, await (await item.getType(type)).text()])
    }
    if (texts.length === 0) throw new DOMException('Only text can be copied.', 'NotAllowedError')
    copyNow(texts)
  },
  read: refuseReading,
  readText: refuseReading
}
define(navigator, 'clipboard', () => clipboard)
`
