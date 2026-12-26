/** As long as a browser may take to draw a page in the new place of its frame. */
const HELD_MS = 1_000
const COLOURS_AND_BLENDS =
  /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|calc|(?:repeating-)?(?:linear|radial|conic)-gradient)$/

const grounds = new WeakMap<Element, string>()
const held = new WeakMap<Element, number>()

/** Takes a page's word for what it stands on, unless it is more than colours. */
export function setPageGround(frame: HTMLIFrameElement, css: string | null): void {
  const isPaint =
    css !== null &&
    !css.includes('\\') &&
    Array.from(css.matchAll(/([\w-]*)\(/g)).every(([, name]) =>
      COLOURS_AND_BLENDS.test(name || 'rgb')
    )
  if (isPaint) {
    grounds.set(frame, css)
  } else {
    grounds.delete(frame)
  }
  if (held.has(frame)) {
    frame.style.background = grounds.get(frame) ?? ''
  }
}

/**
 * Has the pages in `moved` stand on their own ground, not on that of the document, for the few
 * frames that a browser draws without them.
 */
export function holdPageGrounds(moved: Element): void {
  const frames = moved.matches('iframe') ? [moved] : moved.querySelectorAll('iframe')
  for (const frame of frames) {
    const ground = grounds.get(frame)
    if (ground === undefined || !(frame instanceof HTMLElement)) {
      continue
    }
    window.clearTimeout(held.get(frame))
    frame.style.background = ground
    const release = (): void => {
      held.delete(frame)
      frame.style.background = ''
    }
    held.set(frame, window.setTimeout(release, HELD_MS))
  }
}

/** On paper a browser leaves out what the page in a frame stands on. */
function standOnGrounds(event: Event): void {
  for (const frame of document.querySelectorAll('iframe')) {
    const ground = grounds.get(frame)
    if (ground !== undefined) {
      frame.style.background = event.type === 'beforeprint' ? ground : ''
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', standOnGrounds)
  window.addEventListener('afterprint', standOnGrounds)
}
