import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore
} from 'react'
import type {
  WorkbenchPackage,
  WorkbenchRequest,
  WorkbenchResults,
  WorkbenchScope
} from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost, listLegacySkillHost, type SkillHost } from './skill-host-client'
import { readWorkbenchState, writeWorkbenchState } from './skill-workbench-storage'

export {
  readWorkbenchState,
  writeWorkbenchState,
  useWorkbenchState,
  useVolatileDraft
} from './skill-workbench-storage'

export type SkillLocation = { host: SkillHost; scope: WorkbenchScope; workspaceId?: string }
export type Inventory = {
  data?: WorkbenchResults['list']
  readAt?: number
  error?: string
  pending?: boolean
  verifiedGeneration?: number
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
export function inventoryReady(location: SkillLocation, inventory: Inventory): boolean {
  return (
    canRead(location) &&
    location.host.workbenchSupported &&
    !!inventory.data &&
    !inventory.pending &&
    !inventory.error &&
    inventory.verifiedGeneration === (location.host.connectionGeneration ?? 0)
  )
}

function readIdentity(location: SkillLocation): string {
  const { host, scope, workspaceId } = location
  const path =
    scope === 'project' ? host.workspaces.find((w) => w.id === workspaceId)?.path : undefined
  return JSON.stringify([
    locationKey(location),
    host.connectionGeneration,
    host.workbenchSupported,
    host.managementSupported,
    host.reviewedLinksSupported,
    path
  ])
}

export function packageKey(location: SkillLocation, name: string): string {
  return JSON.stringify([locationKey(location), name])
}
export function failureText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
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

async function listInventory(
  { host, scope, workspaceId }: SkillLocation,
  signal: AbortSignal
): Promise<WorkbenchResults['list']> {
  if (host.workbenchSupported) {
    return callSkillHost(host, { action: 'list', scope }, workspaceId, signal)
  }
  const skills = await listLegacySkillHost(host, scope, workspaceId, signal)
  return {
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
  }
}

export function InventoryObserver({
  location,
  revision
}: {
  location: SkillLocation
  revision: number
}): null {
  const key = locationKey(location)
  const identity = canRead(location) ? readIdentity(location) : null
  const generation = location.host.connectionGeneration ?? 0
  const list = useEffectEvent((signal: AbortSignal) => listInventory(location, signal))
  useEffect(() => {
    if (!identity) {
      return
    }
    const controller = new AbortController()
    const previous = inventories.get(key) ?? storedInventory(key)
    let entry: Inventory = { ...previous, pending: true, verifiedGeneration: undefined }
    setInventory(key, entry)
    void list(controller.signal).then(
      (data) => {
        if (controller.signal.aborted || inventories.get(key) !== entry) {
          return
        }
        const snapshot = { data, readAt: Date.now() }
        entry = { ...snapshot, verifiedGeneration: generation }
        setInventory(key, entry)
        writeWorkbenchState(`inventory${key}`, snapshot)
      },
      (error: unknown) => {
        if (controller.signal.aborted || inventories.get(key) !== entry) {
          return
        }
        entry = { ...entry, pending: false, error: failureText(error) }
        setInventory(key, entry)
      }
    )
    return () => {
      controller.abort()
      if (inventories.get(key) === entry) {
        setInventory(key, { ...entry, pending: false, verifiedGeneration: undefined })
      }
    }
  }, [identity, key, generation, revision])
  return null
}

const packageCache = new Map<string, WorkbenchPackage>()

function fileSourceKey(location: SkillLocation, name: string, source: FileSource) {
  return JSON.stringify([packageKey(location, name), source ?? 'canonical'])
}

export function cacheSavedSkillPackage(
  location: SkillLocation,
  data: WorkbenchPackage,
  source?: FileSource
) {
  const key = fileSourceKey(location, data.name, source)
  packageCache.delete(key)
  packageCache.set(key, data)
  if (packageCache.size > 16) {
    const oldest = packageCache.keys().next()
    if (!oldest.done) {
      packageCache.delete(oldest.value)
    }
  }
}

export function useSkillPackage(
  location: SkillLocation | undefined,
  name: string,
  source: FileSource,
  revision: number
) {
  const key = location && name ? fileSourceKey(location, name, source) : ''
  const identity =
    location && key && location.host.workbenchSupported && canRead(location)
      ? readIdentity(location)
      : null
  const request = useMemo(() => ({ key, identity, revision }), [key, identity, revision])
  const [result, setResult] = useState<{
    request: typeof request
    data?: WorkbenchPackage
    error?: string
  } | null>(null)
  const read = useEffectEvent(async (signal: AbortSignal) => {
    if (!location) {
      return
    }
    const { host, scope, workspaceId } = location
    try {
      const data = await callSkillHost(
        host,
        { action: 'read', scope, name, source: source ?? 'canonical' },
        workspaceId,
        signal
      )
      if (!signal.aborted) {
        cacheSavedSkillPackage(location, data, source)
        setResult({ request, data })
      }
    } catch (error) {
      if (!signal.aborted) {
        setResult({ request, error: failureText(error) })
      }
    }
  })
  useEffect(() => {
    if (!request.identity) {
      return
    }
    const controller = new AbortController()
    void read(controller.signal)
    return () => controller.abort()
  }, [request])
  const previous =
    result?.request.key === key && result.request.identity === identity ? result : null
  const current = previous?.request === request ? previous : null
  const offline = location && !location.host.reachable
  const data = offline || previous?.data ? (packageCache.get(key) ?? previous?.data) : undefined
  return {
    data,
    error: previous?.error,
    ready: !!current?.data && current.data.version === data?.version,
    pending: !!identity && !current,
    cached: !!data && data !== current?.data
  }
}
