import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../shared/concurrency/abort-signal-reason'
import {
  prepareQuickOpenFiles,
  rankQuickOpenFilesWithTotalCount,
  type QuickOpenIndexedFile
} from '../../shared/quick-open/quick-open-path-search'
import {
  finalizeResults,
  type QuickOpenRankedResult
} from '../../shared/quick-open/quick-open-result-heap'

const CHUNK_PATHS = 20_000
const MAX_ENTRIES = 4
const MAX_SESSIONS = 16
const MAX_AGE_MS = 30_000
const IDLE_MS = 5 * 60_000
/** Inside the client's 15s RPC limit even when a request waits out an older scan first. */
const REQUEST_WAIT_MS = 13_000
/** Shared scans outlive one request, so a slow tree still answers the next keystroke. */
const SCAN_TIMEOUT_MS = 60_000

const DEFAULT_LIMITS = { maxPaths: 400_000, maxTotalPaths: 600_000, maxChars: 48 * 1024 * 1024 }

export type InventoryScan = (
  consider: (relativePath: string) => void,
  signal: AbortSignal
) => Promise<void>

export type InventorySearchRequest = {
  key: string
  /** One opened search box; a scan started before its first request is stale for it. */
  session: string
  /** Wait for a scan this session can trust instead of answering from an older one. */
  awaitRefresh?: boolean
  query: string
  limit: number
  scan: InventoryScan
  signal?: AbortSignal
}

export type InventorySearchResult = {
  paths: string[]
  totalCount: number
  /** Answered from an older scan while a newer one runs. */
  refreshing: boolean
}

type Inventory = {
  chunks: QuickOpenIndexedFile[][]
  pathCount: number
  startedAt: number
  finishedAt: number
}

type Entry = {
  inventory: Inventory | null
  scan: Promise<Inventory | null> | null
  /** The tree is too big to keep; callers stream it per query until the entry idles out. */
  oversized: boolean
  sessions: Map<string, number>
  idleTimer: ReturnType<typeof setTimeout> | null
}

/** Keeps each workspace's file list on its own host, so typing ranks in memory instead of rescanning. */
export class QuickOpenInventoryCache {
  private readonly entries = new Map<string, Entry>()

  constructor(private readonly limits = DEFAULT_LIMITS) {}

  /** Null when the tree is too big to keep. */
  async search(request: InventorySearchRequest): Promise<InventorySearchResult | null> {
    throwIfSignalAborted(request.signal)
    const entry = this.touch(request.key, request.session)
    if (entry.oversized) {
      return null
    }
    const held = entry.inventory
    if (held && !request.awaitRefresh) {
      const refreshing = !isFresh(entry, held, request.session)
      if (refreshing) {
        void this.scan(entry, request).catch(() => undefined)
      }
      return { ...(await rankInventory(held, request)), refreshing }
    }
    const deadline = performance.now() + REQUEST_WAIT_MS
    let inventory = held
    while (!inventory || (request.awaitRefresh && !isFresh(entry, inventory, request.session))) {
      inventory = await waitForScan(this.scan(entry, request), deadline, request.signal)
      if (!inventory) {
        return null
      }
    }
    return {
      ...(await rankInventory(inventory, request)),
      refreshing: !isFresh(entry, inventory, request.session)
    }
  }

  private touch(key: string, session: string): Entry {
    const entry: Entry = this.entries.get(key) ?? {
      inventory: null,
      scan: null,
      oversized: false,
      sessions: new Map(),
      idleTimer: null
    }
    this.entries.delete(key)
    this.entries.set(key, entry)
    if (!entry.sessions.has(session)) {
      entry.sessions.set(session, performance.now())
      if (entry.sessions.size > MAX_SESSIONS) {
        entry.sessions.delete(entry.sessions.keys().next().value ?? session)
      }
    }
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer)
    }
    entry.idleTimer = setTimeout(() => this.drop(key, entry), IDLE_MS)
    entry.idleTimer.unref()
    this.evict(key)
    return entry
  }

  private scan(entry: Entry, { key, scan }: InventorySearchRequest): Promise<Inventory | null> {
    if (entry.scan) {
      return entry.scan
    }
    const running = this.collect(scan)
      .then((inventory) => {
        entry.inventory = inventory
        entry.oversized = inventory === null
        this.evict(key)
        return inventory
      })
      .finally(() => {
        entry.scan = null
      })
    entry.scan = running
    // Every waiter may have moved on by the time it fails.
    running.catch(() => undefined)
    return running
  }

  private async collect(scan: InventoryScan): Promise<Inventory | null> {
    const startedAt = performance.now()
    const overflow = new AbortController()
    const chunks: QuickOpenIndexedFile[][] = []
    let pending: string[] = []
    let pathCount = 0
    let chars = 0
    const flush = (): void => {
      if (pending.length > 0) {
        chunks.push(prepareQuickOpenFiles(pending))
        pending = []
      }
    }
    try {
      await scan((relativePath) => {
        if (overflow.signal.aborted) {
          return
        }
        pathCount++
        chars += relativePath.length
        if (pathCount > this.limits.maxPaths || chars > this.limits.maxChars) {
          chunks.length = 0
          pending = []
          overflow.abort()
          return
        }
        pending.push(relativePath)
        if (pending.length === CHUNK_PATHS) {
          flush()
        }
      }, overflow.signal)
    } catch (error) {
      if (!overflow.signal.aborted) {
        throw error
      }
    }
    if (overflow.signal.aborted) {
      return null
    }
    flush()
    return { chunks, pathCount, startedAt, finishedAt: performance.now() }
  }

  private evict(keep: string): void {
    const total = (): number =>
      [...this.entries.values()].reduce(
        (sum, { inventory }) => sum + (inventory?.pathCount ?? 0),
        0
      )
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= MAX_ENTRIES && total() <= this.limits.maxTotalPaths) {
        return
      }
      if (key !== keep) {
        this.drop(key, entry)
      }
    }
  }

  private drop(key: string, entry: Entry): void {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer)
    }
    if (this.entries.get(key) === entry) {
      this.entries.delete(key)
    }
  }
}

function isFresh(entry: Entry, inventory: Inventory, session: string): boolean {
  // A forgotten session settles for any scan, so waiting on it always ends.
  const openedAt = entry.sessions.get(session) ?? 0
  return inventory.startedAt >= openedAt && performance.now() - inventory.finishedAt < MAX_AGE_MS
}

async function waitForScan<T>(
  scan: Promise<T>,
  deadline: number,
  signal: AbortSignal | undefined
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('rg file-path search timed out')),
      deadline - performance.now()
    )
  })
  try {
    return await waitForPromiseWithSignal(Promise.race([scan, expired]), signal)
  } finally {
    clearTimeout(timer)
  }
}

async function rankInventory(
  { chunks }: Inventory,
  { query, limit, signal }: InventorySearchRequest
): Promise<{ paths: string[]; totalCount: number }> {
  const best: QuickOpenRankedResult[] = []
  let totalCount = 0
  for (const chunk of chunks) {
    const ranked = rankQuickOpenFilesWithTotalCount(query, chunk, limit)
    for (const result of ranked.results) {
      best.push({ ...result, inputIndex: best.length })
    }
    totalCount += ranked.totalCount
    // A 200k-file workspace ranks for tens of milliseconds; let the host breathe in between.
    await yieldToEventLoop()
    throwIfSignalAborted(signal)
  }
  const paths = finalizeResults(best).slice(0, limit)
  return { paths: paths.map(({ path }) => path), totalCount }
}

const inventories = new QuickOpenInventoryCache()

/** Null when the client sent no session or the tree is too big to keep; the caller then streams. */
export async function searchQuickOpenInventory(
  request: Pick<InventorySearchRequest, 'awaitRefresh' | 'query' | 'limit' | 'signal'> & {
    inventorySession?: string
  },
  listedBy: readonly unknown[],
  scan: (
    ranker: { consider: (relativePath: string) => void },
    signal: AbortSignal,
    timeoutMs: number
  ) => Promise<void>
): Promise<(InventorySearchResult & { truncated: boolean }) | null> {
  if (!request.inventorySession) {
    return null
  }
  const result = await inventories.search({
    key: JSON.stringify(listedBy),
    session: request.inventorySession,
    awaitRefresh: request.awaitRefresh,
    query: request.query,
    limit: request.limit,
    signal: request.signal,
    scan: (consider, signal) => scan({ consider }, signal, SCAN_TIMEOUT_MS)
  })
  return result && { ...result, truncated: result.totalCount > request.limit }
}
