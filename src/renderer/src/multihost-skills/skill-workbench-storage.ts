import { useCallback, useSyncExternalStore } from 'react'

// Keep edits across navigation and reloads, including when a disconnected host cannot be read.
const drafts = new Map<string, unknown>()
const watchers = new Map<string, Set<() => void>>()
function preferenceStorage(key: string): Storage {
  return key.startsWith('inventory') ||
    key.startsWith('split') ||
    ['base', 'scope', 'workspaces'].includes(key)
    ? localStorage
    : sessionStorage
}
export function readWorkbenchState<T>(key: string, fallback: T): T {
  if (drafts.has(key)) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: each namespaced key has one value type shared by its reader and writer.
    return drafts.get(key) as T
  }
  try {
    const stored = preferenceStorage(key).getItem(`orca.multihost-skills.${key}`)
    if (stored !== null) {
      const value: T = JSON.parse(stored)
      drafts.set(key, value)
      return value
    }
  } catch {
    /* Storage can be unavailable in a detached renderer. */
  }
  drafts.set(key, fallback)
  return fallback
}
const volatileDrafts = new Set<string>()
export function useVolatileDraft(key: string): boolean {
  return useSyncExternalStore(useWorkbenchSubscription(key), () => volatileDrafts.has(key))
}
function warnBeforeDraftLoss(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = true
}
export function writeWorkbenchState<T>(key: string, value: T): void {
  drafts.set(key, value)
  const storageKey = `orca.multihost-skills.${key}`
  try {
    const storage = preferenceStorage(key)
    if (value === null) {
      storage.removeItem(storageKey)
    } else {
      storage.setItem(storageKey, JSON.stringify(value))
    }
    volatileDrafts.delete(key)
  } catch {
    if (key.startsWith('draft') && value !== null) {
      volatileDrafts.add(key)
      window.addEventListener('beforeunload', warnBeforeDraftLoss)
    } else {
      volatileDrafts.delete(key)
    }
  }
  if (!volatileDrafts.size) {
    window.removeEventListener('beforeunload', warnBeforeDraftLoss)
  }
  for (const fn of watchers.get(key) ?? []) {
    fn()
  }
}
function useWorkbenchSubscription(key: string) {
  return useCallback(
    (listener: () => void) => {
      let group = watchers.get(key)
      if (!group) {
        group = new Set()
        watchers.set(key, group)
      }
      group.add(listener)
      return () => {
        group.delete(listener)
        if (!group.size) {
          watchers.delete(key)
        }
      }
    },
    [key]
  )
}
export function useWorkbenchState<T>(key: string, fallback: T): [T, (value: T) => void] {
  const value = useSyncExternalStore(useWorkbenchSubscription(key), () =>
    readWorkbenchState(key, fallback)
  )
  return [value, useCallback((next: T) => writeWorkbenchState(key, next), [key])]
}
