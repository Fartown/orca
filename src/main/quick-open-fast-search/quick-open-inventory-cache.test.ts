import { afterEach, describe, expect, it, vi } from 'vitest'
import { QuickOpenPathRanker } from '../../shared/quick-open/quick-open-path-search'
import {
  QuickOpenInventoryCache,
  searchQuickOpenInventory,
  type InventoryScan
} from './quick-open-inventory-cache'

/** A disk whose scans finish only when told to, reading the files present when each one started. */
function fakeDisk(initial: string[]) {
  const disk = { files: initial, started: 0 }
  const finish: (() => void)[] = []
  const scan: InventoryScan = async (consider, signal) => {
    disk.started++
    const seen = [...disk.files]
    await new Promise<void>((resolve) => finish.push(resolve))
    seen.forEach(consider)
    if (signal.aborted) {
      throw new Error('scan stopped')
    }
  }
  const finishNext = async (): Promise<void> => {
    await vi.waitFor(() => expect(finish).not.toHaveLength(0))
    finish.shift()?.()
  }
  return { disk, scan, finishNext }
}

const base = { key: 'root', limit: 32 }

afterEach(() => vi.useRealTimers())

describe('QuickOpenInventoryCache', () => {
  it('answers every keystroke of one search box from a single scan, even after the first is aborted', async () => {
    const { disk, scan, finishNext } = fakeDisk(['src/report.ts', 'docs/other.md'])
    const cache = new QuickOpenInventoryCache()
    const first = new AbortController()
    const aborted = cache.search({ ...base, session: 'a', query: 'r', scan, signal: first.signal })
    first.abort()
    await expect(aborted).rejects.toThrow()

    const second = cache.search({ ...base, session: 'a', query: 'repo', scan })
    await finishNext()
    expect(await second).toEqual({ paths: ['src/report.ts'], totalCount: 1, refreshing: false })
    expect(await cache.search({ ...base, session: 'a', query: 'other.md', scan })).toMatchObject({
      paths: ['docs/other.md'],
      refreshing: false
    })
    expect(disk.started).toBe(1)
  })

  it('shows a reopened search box the old list at once and new files after the refresh', async () => {
    const { disk, scan, finishNext } = fakeDisk(['old/report.md'])
    const cache = new QuickOpenInventoryCache()
    const warm = cache.search({ ...base, session: 'a', query: 'report', scan })
    await finishNext()
    await warm

    disk.files = ['old/report.md', 'new/report.md']
    const reopened = { ...base, session: 'b', query: 'report', scan }
    expect(await cache.search(reopened)).toMatchObject({
      paths: ['old/report.md'],
      refreshing: true
    })
    const refreshed = cache.search({ ...reopened, awaitRefresh: true })
    await finishNext()
    expect(await refreshed).toMatchObject({
      paths: ['new/report.md', 'old/report.md'],
      refreshing: false
    })
    expect(disk.started).toBe(2)
  })

  it('does not trust a scan that was already running when the search box opened', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    const { disk, scan, finishNext } = fakeDisk(['old.md'])
    const cache = new QuickOpenInventoryCache()
    const before = cache.search({ ...base, session: 'a', query: 'md', scan })
    disk.files = ['old.md', 'created.md']
    vi.advanceTimersByTime(1)
    const opened = cache.search({ ...base, session: 'b', query: 'md', scan, awaitRefresh: true })
    await finishNext()
    await before
    await finishNext()
    expect((await opened)?.paths).toContain('created.md')
  })

  it('keeps answering from the last good list when a rescan fails', async () => {
    const { scan, finishNext } = fakeDisk(['kept.md'])
    const cache = new QuickOpenInventoryCache()
    const warm = cache.search({ ...base, session: 'a', query: 'kept', scan })
    await finishNext()
    await warm
    const failing: InventoryScan = async () => {
      throw new Error('rg failed')
    }
    const reopened = { ...base, session: 'b', query: 'kept', scan: failing }
    await expect(cache.search({ ...reopened, awaitRefresh: true })).rejects.toThrow('rg failed')
    expect((await cache.search(reopened))?.paths).toEqual(['kept.md'])
  })

  it('stops a scan that outgrows the limit and never retains that tree', async () => {
    let started = 0
    let stopped = false
    const scan: InventoryScan = async (consider, signal) => {
      started++
      for (let index = 0; index < 50; index++) {
        consider(`file-${index}.md`)
      }
      stopped = signal.aborted
      throw new Error('scan stopped')
    }
    const cache = new QuickOpenInventoryCache({ maxPaths: 10, maxTotalPaths: 10, maxChars: 1_000 })
    expect(await cache.search({ ...base, session: 'a', query: 'file', scan })).toBeNull()
    expect(stopped).toBe(true)
    expect(await cache.search({ ...base, session: 'a', query: 'file-1', scan })).toBeNull()
    expect(started).toBe(1)
  })

  it('rescans an open search box once its list is 30 seconds old', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    const { disk, scan, finishNext } = fakeDisk(['old.md'])
    const cache = new QuickOpenInventoryCache()
    const first = cache.search({ ...base, session: 'a', query: 'md', scan })
    await finishNext()
    await first
    disk.files = ['old.md', 'created.md']
    vi.advanceTimersByTime(29_999)
    expect(await cache.search({ ...base, session: 'a', query: 'md', scan })).toMatchObject({
      refreshing: false
    })
    vi.advanceTimersByTime(1)
    expect(await cache.search({ ...base, session: 'a', query: 'md', scan })).toMatchObject({
      refreshing: true
    })
    const refreshed = cache.search({ ...base, session: 'a', query: 'md', scan, awaitRefresh: true })
    await finishNext()
    expect((await refreshed)?.paths).toContain('created.md')
  })

  it('never answers from a list taken under other rules', async () => {
    const request = { inventorySession: 'a', query: 'env', limit: 32 }
    const withIgnored = await searchQuickOpenInventory(
      request,
      ['/repo', '--no-ignore-vcs'],
      async (ranker) => ranker.consider('secret.env')
    )
    const withoutIgnored = await searchQuickOpenInventory(request, ['/repo'], async (ranker) =>
      ranker.consider('sample.env')
    )
    expect([withIgnored?.paths, withoutIgnored?.paths]).toEqual([['secret.env'], ['sample.env']])
  })

  it('ranks a multi-chunk list exactly like the streaming scan', async () => {
    const files = Array.from(
      { length: 45_000 },
      (_, index) => `${index % 7 ? 'src' : 'docs/report'}/part-${index % 311}/file${index}.ts`
    )
    const scan: InventoryScan = async (consider) => files.forEach(consider)
    const cache = new QuickOpenInventoryCache()
    for (const query of ['report file44', 'src/part-3', 'file7.ts']) {
      const streaming = new QuickOpenPathRanker(query, 32)
      files.forEach((path) => streaming.consider(path))
      expect(await cache.search({ ...base, session: 'a', query, scan })).toMatchObject(
        streaming.result()
      )
    }
  })
})
