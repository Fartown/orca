import { isHiddenElement, PRIVATE_HTML } from './html-dom-point'

type Point = { clientX: number; clientY: number }

function scrollChain(el: Element | null) {
  const targets: { node: Element; x: boolean; y: boolean }[] = []
  for (
    let node = el;
    node && node !== node.ownerDocument.scrollingElement;
    node = node.parentElement
  ) {
    const css = node.ownerDocument.defaultView!.getComputedStyle(node)
    const x = node.scrollWidth > node.clientWidth && /auto|scroll/.test(css.overflowX)
    const y = node.scrollHeight > node.clientHeight && /auto|scroll/.test(css.overflowY)
    if (x || y) {
      targets.push({ node, x, y })
    }
  }
  if (!targets.length) {
    return undefined
  }
  return (left: number, top: number) => {
    for (const { node, x, y } of targets) {
      const { scrollTop, scrollLeft } = node
      node.scrollBy({ left: x ? left : 0, top: y ? top : 0, behavior: 'instant' })
      left -= node.scrollLeft - scrollLeft
      top -= node.scrollTop - scrollTop
      if (!left && !top) {
        return
      }
    }
    el?.ownerDocument.defaultView?.scrollBy({ left, top, behavior: 'instant' })
  }
}

function inputParent(doc: Document): Element {
  // A modal makes every node outside its subtree inert, even another top-layer item.
  return (
    doc.elementFromPoint(1, 1)?.closest('dialog:modal') ??
    doc.activeElement?.closest('dialog:modal') ??
    doc.querySelector('dialog:modal') ??
    doc.documentElement
  )
}

// A separate event path also isolates listeners the reviewed page registered on window before us.
export function createPickerInput(doc: Document, signal: AbortSignal, cancel: () => void) {
  const previous = doc.activeElement
  // oxlint-disable-next-line react/iframe-missing-sandbox -- An empty layer of our own that loads nothing.
  const layer = doc.createElement('iframe')
  if (typeof layer.showPopover !== 'function') {
    return undefined
  }
  layer.popover = 'manual'
  layer.style.cssText =
    'all:initial!important;display:block!important;position:fixed!important;inset:0!important;width:100%!important;height:100%!important;border:0!important;background:transparent!important;z-index:2147483647!important'
  inputParent(doc).append(layer)
  const win = layer.contentWindow
  const body = layer.contentDocument?.body
  if (!win || !body) {
    layer.remove()
    return undefined
  }
  body.style.cssText = 'margin:0;outline:0;overflow:hidden;height:100vh'
  body.tabIndex = 0
  const raise = (): boolean => {
    try {
      const parent = inputParent(doc)
      if (layer.parentElement !== parent) {
        parent.moveBefore(layer, null)
      }
      if (layer.matches(':popover-open')) {
        layer.hidePopover()
      }
      layer.showPopover()
      body.focus({ preventScroll: true })
      return (
        layer.matches(':popover-open') &&
        doc.activeElement === layer &&
        doc.elementFromPoint(1, 1) === layer
      )
    } catch {
      return false
    }
  }
  const options = { signal, capture: true }
  let pending = false
  function scheduleRaise(): void {
    if (pending) {
      return
    }
    pending = true
    queueMicrotask(() => {
      if (!signal.aborted && !raise()) {
        cancel()
      }
      pending = false
    })
  }
  if (!raise()) {
    close()
    return undefined
  }
  doc.addEventListener('beforetoggle', scheduleRaise, options)
  doc.addEventListener('fullscreenchange', scheduleRaise, options)
  const lostInput = (): void => {
    doc.defaultView!.requestAnimationFrame(() => {
      if (signal.aborted) {
        return
      }
      // Electron finishes returning focus to the guest body after its focus event.
      if (layer.isConnected && doc.hasFocus() && doc.activeElement === doc.body) {
        body.focus({ preventScroll: true })
      }
      if (!layer.isConnected || (doc.hasFocus() && doc.activeElement !== layer)) {
        cancel()
      }
    })
  }
  doc.defaultView!.addEventListener('focus', lostInput, { signal })
  win.addEventListener('pagehide', lostInput, options)
  const hit = ({ clientX, clientY }: Point) =>
    doc.elementsFromPoint(clientX, clientY).find((el) => el !== layer) ?? null

  function next(
    current: Element | null,
    reverse: boolean,
    target: (node: Element) => Element | null
  ): Element | null {
    const nodes = (layer.closest('dialog:modal') ?? doc.body).querySelectorAll(
      'button,a[href],summary,[tabindex],[role=button],img,canvas,td,th'
    )
    const index = current ? Array.prototype.indexOf.call(nodes, current) : -1
    const start = index === -1 && reverse ? 0 : index
    for (let i = 1; i <= nodes.length; i++) {
      const node = nodes[(start + (reverse ? -i : i) + nodes.length) % nodes.length]!
      if (
        !node.closest(`${PRIVATE_HTML},[inert],:disabled,[tabindex="-1"]`) &&
        target(node) === node &&
        node.getClientRects().length &&
        !isHiddenElement(node)
      ) {
        node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
        return node
      }
    }
    return null
  }

  // Native scrolling chains to the root. Inner scrollers sit behind the input frame.
  let scroll: ReturnType<typeof scrollChain>
  let touch: Touch | undefined
  win.addEventListener(
    'touchstart',
    (event) => {
      touch = event.touches[0]
      scroll = touch ? scrollChain(hit(touch)) : undefined
    },
    { passive: true }
  )
  win.addEventListener(
    'touchmove',
    (event) => {
      const point = event.touches[0]
      if (!scroll || !touch || !point || event.touches.length !== 1) {
        return
      }
      event.preventDefault()
      scroll(touch.clientX - point.clientX, touch.clientY - point.clientY)
      touch = point
    },
    { passive: false }
  )
  win.addEventListener(
    'wheel',
    (event) => {
      const move = scrollChain(hit(event))
      if (!move || event.ctrlKey) {
        return
      }
      event.preventDefault()
      move(event.deltaX, event.deltaY)
    },
    { passive: false }
  )

  function close(): void {
    const restore = doc.activeElement === layer && doc.hasFocus()
    layer.remove()
    if (restore && previous instanceof doc.defaultView!.HTMLElement && previous.isConnected) {
      previous.focus({ preventScroll: true })
    }
  }
  return { win, body, hit, next, close }
}
