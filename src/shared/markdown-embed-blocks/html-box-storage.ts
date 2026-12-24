import type { HtmlBoxStorage, HtmlBoxStorageChange } from './html-box-messages'

/** Every html-box page on this device reads and writes the same keys, as pages of one site do. */
const PREFIX = 'orca.htmlBox/'

type Listener = (change: HtmlBoxStorageChange, from: string | null) => void
const listeners = new Set<Listener>()

function storedKeys(): string[] {
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
  return keys.filter((key) => key !== null).filter((key) => key.startsWith(PREFIX))
}

export function readHtmlBoxStorage(): HtmlBoxStorage {
  return Object.fromEntries(
    storedKeys().map((key) => [key.slice(PREFIX.length), localStorage.getItem(key) ?? ''])
  )
}

/** Keeps what the page on channel `from` wrote and tells the other pages. */
export function changeHtmlBoxStorage(change: HtmlBoxStorageChange, from: string): void {
  try {
    if (change.key === null) {
      storedKeys().forEach((key) => localStorage.removeItem(key))
    } else if (change.value === null) {
      localStorage.removeItem(PREFIX + change.key)
    } else {
      localStorage.setItem(PREFIX + change.key, change.value)
    }
  } catch {
    // The device refused to store more; the pages open now still see the value.
  }
  listeners.forEach((listener) => listener(change, from))
}

// Other windows of the app keep the same store; the browser tells this one about their writes.
function onOtherWindow(event: StorageEvent): void {
  if (event.storageArea === localStorage && event.key?.startsWith(PREFIX)) {
    const change = { key: event.key.slice(PREFIX.length), value: event.newValue }
    listeners.forEach((listener) => listener(change, null))
  }
}

export function subscribeHtmlBoxStorage(listener: Listener): () => void {
  if (listeners.size === 0) {
    window.addEventListener('storage', onOtherWindow)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('storage', onOtherWindow)
    }
  }
}
