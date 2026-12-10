import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'orca.botItemsTaskSource.active'
const listeners = new Set<() => void>()

function read(): boolean {
  try {
    // Why on unless turned off: bot items are the one task list this fork keeps.
    return window.localStorage.getItem(STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

let active = read()

export function setBotItemsTaskSourceActive(next: boolean): void {
  if (next === active) {
    return
  }
  active = next
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
  } catch {
    // The choice then lasts for this window only.
  }
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const snapshot = (): boolean => active

/** True while the task page shows bot items in place of an upstream source. */
export function useBotItemsTaskSourceChosen(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
