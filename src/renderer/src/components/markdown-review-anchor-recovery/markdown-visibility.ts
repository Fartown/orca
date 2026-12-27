export function hiddenMarkdownNode(node: Node, root: HTMLElement): boolean {
  let el = node instanceof HTMLElement ? node : node.parentElement
  while (el && el !== root) {
    const style = window.getComputedStyle(el)
    if (
      el.hidden ||
      el.getAttribute('aria-hidden') === 'true' ||
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.opacity === '0'
    ) {
      return true
    }
    if (
      el.tagName === 'DETAILS' &&
      !el.hasAttribute('open') &&
      !el.querySelector('summary')?.contains(node)
    ) {
      return true
    }
    el = el.parentElement
  }
  return false
}

/** Controls, and what drawings and pages do inside their own place, e.g. while one is zoomed. */
const notText =
  '[data-orca-export-hide],.markdown-annotation-controls,[data-embed-block],[data-page-block]'

export function observeMarkdownVisibility(
  root: HTMLElement,
  update: () => void,
  watchContent = false
) {
  let frame = 0
  const schedule = () => {
    if (!frame) {
      frame = window.requestAnimationFrame(() => {
        frame = 0
        update()
      })
    }
  }
  const mutations = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target instanceof Element ? record.target : record.target.parentElement
      if (el?.closest(notText)) {
        continue
      }
      if (
        record.type === 'childList' &&
        [...record.addedNodes, ...record.removedNodes].every(
          (node) =>
            node instanceof Element &&
            node.matches('[data-orca-export-hide],.markdown-annotation-controls')
        )
      ) {
        continue
      }
      schedule()
      break
    }
  })
  mutations.observe(root, {
    subtree: true,
    childList: watchContent,
    characterData: watchContent,
    attributeFilter: ['hidden', 'open', 'aria-hidden', 'style', 'data-markdown-preview-incomplete']
  })
  const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : undefined
  resize?.observe(root)
  root.addEventListener('toggle', schedule, true)
  root.addEventListener('load', schedule, true)
  return () => {
    mutations.disconnect()
    resize?.disconnect()
    root.removeEventListener('toggle', schedule, true)
    root.removeEventListener('load', schedule, true)
    window.cancelAnimationFrame(frame)
  }
}
