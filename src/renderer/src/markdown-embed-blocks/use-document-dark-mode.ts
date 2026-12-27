import { useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
let observer: MutationObserver | null = null

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!observer) {
    observer = new MutationObserver(() => listeners.forEach((notify) => notify()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      observer?.disconnect()
      observer = null
    }
  }
}

export const isDocumentDark = (): boolean => document.documentElement.classList.contains('dark')

/** Whether the window shows its dark theme; the app and the share page both mark the root element. */
export function useDocumentDarkMode(): boolean {
  return useSyncExternalStore(subscribe, isDocumentDark)
}
