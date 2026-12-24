import {
  HTML_BOX_STORAGE_LIMIT,
  HTML_BOX_STORAGE_PREFIX as PREFIX,
  type HtmlBoxStorage,
  type HtmlBoxStorageChange
} from './html-box-messages'

type Listener = (change: HtmlBoxStorageChange, from: string | null) => void
const listeners = new Set<Listener>()

function storedKeys(prefix = PREFIX): string[] {
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
  return keys.filter((key) => key !== null).filter((key) => key.startsWith(prefix))
}

const sizeOf = (keys: string[]): number =>
  keys.reduce((total, key) => total + key.length + (localStorage.getItem(key)?.length ?? 0), 0)

export function readHtmlBoxStorage(): HtmlBoxStorage {
  return Object.fromEntries(
    storedKeys().map((key) => [key.slice(PREFIX.length), localStorage.getItem(key) ?? ''])
  )
}

/** Every browser lets a site keep this many characters, unless this one shows otherwise. */
let surelyFits = 2_500_000
const TRIAL_KEY = 'orca.htmlBoxRoom'
/** How closely the room left is measured, in characters. */
const TRIAL_STEP = 1_000

function hasRoomFor(length: number): boolean {
  try {
    // Two bytes a character in every browser, whatever it counts in.
    localStorage.setItem(TRIAL_KEY, '\uffff'.repeat(length))
    return true
  } catch {
    return false
  } finally {
    localStorage.removeItem(TRIAL_KEY)
  }
}

function measureRoom(used: number): number {
  const kept = sizeOf(storedKeys())
  let fits = 0
  let fails = HTML_BOX_STORAGE_LIMIT - kept
  if (fails <= 0 || used + fails <= surelyFits || hasRoomFor(fails)) {
    return HTML_BOX_STORAGE_LIMIT
  }
  while (fails - fits > TRIAL_STEP) {
    const middle = Math.floor((fits + fails) / 2)
    if (hasRoomFor(middle)) {
      fits = middle
    } else {
      fails = middle
    }
  }
  return kept + fits
}

let measured = { used: -1, room: 0 }

/** Characters all pages may keep between them. The rest of the app shares the space, and may leave less. */
export function htmlBoxStorageRoom(): number {
  const used = sizeOf(storedKeys(''))
  if (used !== measured.used) {
    measured = { used, room: measureRoom(used) }
  }
  return measured.room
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
      surelyFits = 0
      measured.used = -1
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
