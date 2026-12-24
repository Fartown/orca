import { useSyncExternalStore } from 'react'

let printing = false

function subscribe(listener: () => void): () => void {
  const onPrint = (event: Event): void => {
    printing = event.type === 'beforeprint'
    listener()
  }
  window.addEventListener('beforeprint', onPrint)
  window.addEventListener('afterprint', onPrint)
  return () => {
    window.removeEventListener('beforeprint', onPrint)
    window.removeEventListener('afterprint', onPrint)
  }
}

/** Paper shows the whole document at once, so what waits for the reader has to be there. */
export function usePrinting(): boolean {
  return useSyncExternalStore(subscribe, () => printing)
}
