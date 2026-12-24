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

/** A value the device had no room for, and what its key still holds. */
export type HtmlBoxStorageRefusal = { key: string; value: string; kept: string | null }

/** Keeps what the page on channel `from` wrote and tells the other pages, unless there is no room. */
export function changeHtmlBoxStorage(
  change: HtmlBoxStorageChange,
  from: string
): HtmlBoxStorageRefusal | null {
  const { key, value } = change
  if (key === null) {
    storedKeys().forEach((stored) => localStorage.removeItem(stored))
  } else if (value === null) {
    localStorage.removeItem(PREFIX + key)
  } else {
    try {
      localStorage.setItem(PREFIX + key, value)
    } catch {
      return { key, value, kept: localStorage.getItem(PREFIX + key) }
    }
  }
  listeners.forEach((listener) => listener(change, from))
  return null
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
