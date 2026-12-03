import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type {
  WorkbenchPackage,
  WorkbenchRequest,
  WorkbenchResults,
  WorkbenchScope
} from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost, listLegacySkillHost, type SkillHost } from './skill-host-client'

export type SkillLocation = { host: SkillHost; scope: WorkbenchScope; workspaceId?: string }
export type Inventory = {
  data?: WorkbenchResults['list']
  readAt?: number
  error?: string
  pending?: boolean
}
export type FileSource = Extract<WorkbenchRequest, { action: 'read' }>['source']
export type SkillNote = {
  id: string
  path: string
  line: number
  endLine: number
  quote: string
  comment: string
  source: string
  version: string | null
}
export function locationKey({ host, scope, workspaceId }: SkillLocation): string {
  return JSON.stringify([
    host.id,
    host.pairingRevision,
    scope,
    scope === 'project' ? workspaceId : ''
  ])
}
export function canRead(location: SkillLocation): boolean {
  return location.host.reachable && (location.scope === 'global' || Boolean(location.workspaceId))
}
export function packageKey(location: SkillLocation, name: string): string {
  return JSON.stringify([locationKey(location), name])
}
export function failureText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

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
let inventories = new Map<string, Inventory>()
const inventoryListeners = new Set<() => void>()
function subscribeInventory(listener: () => void) {
  inventoryListeners.add(listener)
  return () => {
    inventoryListeners.delete(listener)
  }
}
function setInventory(key: string, value: Inventory) {
  inventories = new Map(inventories).set(key, value)
  for (const notify of inventoryListeners) {
    notify()
  }
}
function storedInventory(key: string) {
  return readWorkbenchState<Inventory>(`inventory${key}`, {})
}
export function useInventoryLookup() {
  const snapshot = useSyncExternalStore(subscribeInventory, () => inventories)
  return useCallback(
    (location: SkillLocation) => {
      const key = locationKey(location)
      return snapshot.get(key) ?? storedInventory(key)
    },
    [snapshot]
  )
}
const packageCache = new Map<string, WorkbenchPackage>()
function inventoryFor(location: SkillLocation): Inventory {
  const key = locationKey(location)
  return inventories.get(key) ?? readWorkbenchState<Inventory>(`inventory${key}`, {})
}

export function InventoryObserver({
  location,
  revision
}: {
  location: SkillLocation
  revision: number
}): null {
  const { host, scope, workspaceId } = location
  useEffect(() => {
    if (!canRead({ host, scope, workspaceId })) {
      return
    }
    let active = true
    const key = locationKey({ host, scope, workspaceId })
    const previous = inventoryFor({ host, scope, workspaceId })
    setInventory(key, { ...previous, pending: true, error: undefined })
    const listing = host.workbenchSupported
      ? callSkillHost(host, { action: 'list', scope }, workspaceId)
      : listLegacySkillHost(host, scope, workspaceId).then((skills) => ({
          root: '',
          warnings: [],
          skills: skills.map((skill) => ({
            name: skill.name,
            description: skill.description,
            canonical: false,
            placements: [],
            version: null,
            updatedAt: null,
            fileCount: 0,
            gitStatus: null,
            dirtyWorktree: null
          }))
        }))
    void listing.then(
      (data) => {
        if (!active) {
          return
        }
        const entry = { data, readAt: Date.now() }
        setInventory(key, entry)
        writeWorkbenchState(`inventory${key}`, entry)
      },
      (error: unknown) => {
        if (!active) {
          return
        }
        setInventory(key, { ...previous, pending: false, error: failureText(error) })
      }
    )
    return () => {
      active = false
    }
  }, [host, scope, workspaceId, revision])
  return null
}

export function useSkillPackage(
  location: SkillLocation | undefined,
  name: string,
  source: FileSource,
  revision: number
) {
  const host = location?.host
  const scope = location?.scope
  const workspaceId = location?.workspaceId
  const sourceKey = JSON.stringify(source ?? 'canonical')
  const key = location && name ? JSON.stringify([packageKey(location, name), sourceKey]) : ''
  const [result, setResult] = useState<{
    key: string
    revision: number
    data?: WorkbenchPackage
    error?: string
  } | null>(null)
  useEffect(() => {
    if (!host?.workbenchSupported || !scope || !name || !canRead({ host, scope, workspaceId })) {
      return
    }
    let active = true
    const readSource: FileSource = JSON.parse(sourceKey)
    void callSkillHost(host, { action: 'read', scope, name, source: readSource }, workspaceId).then(
      (data) => {
        if (active) {
          packageCache.delete(key)
          packageCache.set(key, data)
          if (packageCache.size > 16) {
            const oldest = packageCache.keys().next()
            if (!oldest.done) {
              packageCache.delete(oldest.value)
            }
          }
          setResult({ key, revision, data })
        }
      },
      (error: unknown) => {
        if (active) {
          setResult({ key, revision, error: failureText(error) })
        }
      }
    )
    return () => {
      active = false
    }
  }, [host, scope, workspaceId, name, key, sourceKey, revision])
  const current = result?.key === key && result.revision === revision ? result : undefined
  return {
    data: current?.data ?? packageCache.get(key),
    error: current?.error,
    ready: Boolean(current?.data && location && canRead(location))
  }
}
