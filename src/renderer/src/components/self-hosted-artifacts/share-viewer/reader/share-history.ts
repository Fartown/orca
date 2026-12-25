import { useEffect, useRef } from 'react'

/** Only these have a "back" that a reader expects to close what is over the text. */
const isTouch = window.matchMedia('(pointer: coarse)')

/** What is open over the text now, the last one on top; each has an entry of its own in the history. */
const layers: { close: () => void }[] = []
let isLeaving = false
/** An address that was set while something was open: it belongs to the page, not to that entry. */
let pendingUrl: string | null = null

function depth(): number {
  const state: unknown = history.state
  return typeof state === 'object' &&
    state !== null &&
    'layers' in state &&
    typeof state.layers === 'number'
    ? state.layers
    : 0
}

function sync(): void {
  if (isLeaving) {
    return
  }
  const extra = depth() - layers.length
  if (extra > 0) {
    isLeaving = true
    history.go(-extra)
    return
  }
  for (let missing = -extra; missing > 0; missing -= 1) {
    history.pushState({ layers: depth() + 1 }, '')
  }
  if (pendingUrl !== null && depth() === 0) {
    history.replaceState(null, '', pendingUrl)
    pendingUrl = null
  }
}

window.addEventListener('popstate', () => {
  if (isLeaving) {
    isLeaving = false
  } else {
    for (const { close } of layers.splice(depth()).toReversed()) {
      close()
    }
  }
  sync()
})
// A page that was reloaded with something open still has its entry.
sync()

/** Lets "back" on a phone close what is open rather than leave the page. */
export function useCloseWithBack(isOpen: boolean, onClose: () => void): void {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!isOpen || !isTouch.matches) {
      return
    }
    const layer = { close: () => close.current() }
    layers.push(layer)
    sync()
    return () => {
      const at = layers.indexOf(layer)
      if (at !== -1) {
        layers.splice(at, 1)
      }
      sync()
    }
  }, [isOpen])
}

export function replaceShareUrl(url: string): void {
  pendingUrl = url
  sync()
}

/** Goes to another document. What is open goes first, else "back" would stop at it on the way. */
export async function pushShareUrl(url: string): Promise<void> {
  layers.length = 0
  sync()
  if (isLeaving) {
    await new Promise<void>((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true })
      setTimeout(resolve, 300)
    })
    isLeaving = false
  }
  history.pushState(null, '', url)
}
