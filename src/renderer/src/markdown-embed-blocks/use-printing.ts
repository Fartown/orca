import { useSyncExternalStore } from 'react'

let printing = false
const listeners = new Set<() => void>()

/** Paper shows the whole document at once, so what waits for the reader has to be there. */
export const isPrinting = (): boolean => printing

/** A page that needs a while to have everything there says so before the browser does. */
export function setPrinting(next: boolean): void {
  if (printing !== next) {
    printing = next
    Array.from(listeners).forEach((listener) => listener())
  }
}

// What only reads the text of a document loads this without a window.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', () => setPrinting(true))
  window.addEventListener('afterprint', () => setPrinting(false))
}

export function watchPrinting(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const usePrinting = (): boolean => useSyncExternalStore(watchPrinting, isPrinting)
