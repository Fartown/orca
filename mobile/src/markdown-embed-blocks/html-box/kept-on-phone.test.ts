import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HtmlBoxKeeping } from '../../../../src/shared/markdown-embed-blocks/html-box-connection'
import type { PageDeviceStore } from '../../mobile-web-shell/bridge/page-storage/page-device-store'

/** A phone's own store: `rows` outlives the app, `room` and `answers` are the phone's to change. */
function phone() {
  const state = { rows: new Map<string, string>(), room: Infinity, answers: true, writes: 0 }
  const store: PageDeviceStore = {
    available: () => true,
    read: async (_table, keys) =>
      state.answers
        ? { status: 'ok', values: keys.map((key) => state.rows.get(key) ?? null) }
        : { status: 'unavailable' },
    async write(_table, ops) {
      state.writes += 1
      if (!state.answers) {
        return { written: false, refusal: 'unavailable' }
      }
      for (const { key, value } of ops) {
        const size = Array.from(state.rows.values()).reduce((sum, row) => sum + row.length, 0)
        if (size + (value?.length ?? 0) > state.room) {
          return { written: false, refusal: 'over-cap' }
        }
        if (value === null) {
          state.rows.delete(key)
        } else {
          state.rows.set(key, value)
        }
      }
      return { written: true }
    }
  }
  /** Starts the app anew: all it remembers itself is gone. */
  const openApp = async () => {
    vi.resetModules()
    const shell = await import('../../mobile-web-shell/bridge/page-storage/page-device-store')
    shell.publishPageDeviceStore(store)
    const { openKeepingOnPhone } = await import('./kept-on-phone')
    return openKeepingOnPhone
  }
  return { state, openApp }
}

/** Text that packing does not make smaller. */
function noise(length: number): string {
  let seed = 7
  return Array.from({ length }, () => {
    seed = (seed * 48_271) % 2_147_483_647
    return String.fromCharCode(33 + (seed % 90))
  }).join('')
}

const createDatabase = (keeping: HtmlBoxKeeping, name: string, value: unknown) =>
  keeping.databases.save({
    name,
    from: 0,
    version: 1,
    stores: [{ name: 's', keyPath: null, autoIncrement: false, lastKey: 0, indexes: [] }],
    changes: [{ store: 's', cleared: false, puts: [['k', value]], deletes: [] }]
  })
const valueIn = async (keeping: HtmlBoxKeeping, name: string): Promise<unknown> =>
  (await keeping.databases.read(name))?.stores[0]?.records[0]?.[1]

let device: ReturnType<typeof phone>
beforeEach(() => {
  device = phone()
})

describe('what pages keep on a phone', () => {
  it('is there after the app was closed, however large', async () => {
    const large = noise(900_000)
    const { keeping } = await (await device.openApp())(false)
    expect(await keeping.change({ key: 'draft', value: large }, 'page')).toBeNull()
    await createDatabase(keeping, 'notes', large)
    await createDatabase(keeping, 'small', 1)
    await keeping.databases.save({
      name: 'small',
      from: 1,
      version: 1,
      stores: [],
      changes: [{ store: 's', cleared: false, puts: [['k', 2]], deletes: [] }]
    })

    const { storage, keeping: later } = await (await device.openApp())(false)
    expect(storage()).toEqual({ draft: large })
    expect(await valueIn(later, 'notes')).toBe(large)
    expect(await later.databases.list()).toEqual([
      { name: 'notes', version: 1 },
      { name: 'small', version: 1 }
    ])
  })

  it('is not taken for nothing, nor written over, when the phone does not say what there is', async () => {
    const before = await (await device.openApp())(false)
    await before.keeping.change({ key: 'draft', value: 'kept' }, 'page')
    await createDatabase(before.keeping, 'notes', 'kept')

    const open = await device.openApp()
    const { keeping } = await open(false)
    device.state.answers = false
    await expect(keeping.databases.read('notes')).rejects.toThrow()
    await expect(createDatabase(keeping, 'notes', 'new')).rejects.toThrow()
    const openAgain = await device.openApp()
    await expect(openAgain(false)).rejects.toThrow()

    device.state.answers = true
    const { storage, keeping: later } = await openAgain(false)
    expect(storage()).toEqual({ draft: 'kept' })
    expect(await valueIn(later, 'notes')).toBe('kept')
    expect(await createDatabase(later, 'notes', 'new')).toEqual({ kept: false, version: 1 })
  })

  it('tells of what got lost once, and has a place to start over in', async () => {
    const { keeping } = await (await device.openApp())(false)
    await createDatabase(keeping, 'notes', noise(900_000))
    const lost = Array.from(device.state.rows.keys()).find((key) =>
      key.endsWith('1/database/notes')
    )
    device.state.rows.delete(lost ?? '')

    const { keeping: later } = await (await device.openApp())(false)
    await expect(later.databases.read('notes')).rejects.toThrow('broken')
    expect(await later.databases.read('notes')).toBeNull()
    await createDatabase(later, 'notes', 'new')
    const { keeping: last } = await (await device.openApp())(false)
    expect(await valueIn(last, 'notes')).toBe('new')
  })

  it('stays apart under names that look like a part of one another', async () => {
    const names = ['notes', 'notes/a0', 'a0/notes', 'a/notes', 'a1/database/notes', '']
    const { keeping } = await (await device.openApp())(false)
    for (const name of names) {
      await createDatabase(keeping, name, `in ${name}`)
    }
    await keeping.databases.remove('a0/notes')

    const { keeping: later } = await (await device.openApp())(false)
    const found = await Promise.all(names.map((name) => valueIn(later, name)))
    expect(found).toEqual(names.map((name) => (name === 'a0/notes' ? undefined : `in ${name}`)))
  })

  it('stays as it was when the phone has no room for a change, and other pages hear nothing of it', async () => {
    const { storage, keeping } = await (await device.openApp())(false)
    await keeping.change({ key: 'draft', value: 'first' }, 'page')
    await createDatabase(keeping, 'notes', 'first')
    device.state.room = 5_000

    const said: unknown[] = []
    keeping.subscribe(({ key, value }, from) => said.push(['heard', key, value, from]))
    const change = async (key: string, value: string, from: string) =>
      said.push([from, await keeping.change({ key, value }, from)])
    await Promise.all([
      change('small', 'fits', 'page'),
      change('draft', noise(9_000), 'page'),
      change('draft', 'second', 'other page'),
      change('more', noise(9_000), 'page')
    ])
    expect(said).toEqual([
      ['heard', 'small', 'fits', 'page'],
      ['page', null],
      ['page', [{ key: 'draft', value: 'first' }]],
      ['heard', 'draft', 'second', 'other page'],
      ['other page', null],
      ['page', [{ key: 'more', value: null }]]
    ])
    await expect(createDatabase(keeping, 'more', noise(9_000))).rejects.toMatchObject({
      name: 'QuotaExceededError'
    })
    const kept = { draft: 'second', small: 'fits' }
    expect(storage()).toEqual(kept)
    const later = await (await device.openApp())(false)
    expect(later.storage()).toEqual(kept)
    expect(await later.keeping.databases.read('more')).toBeNull()
  })

  it('comes back to the page that could not remove it, and no other page hears of that', async () => {
    const { storage, keeping } = await (await device.openApp())(false)
    await keeping.change({ key: 'draft', value: 'kept' }, 'page')
    await keeping.change({ key: 'list', value: 'kept too' }, 'page')
    await createDatabase(keeping, 'notes', 'kept')
    const heard: unknown[] = []
    keeping.subscribe((change) => heard.push(change))

    device.state.answers = false
    device.state.writes = 0
    const all = [
      { key: 'draft', value: 'kept' },
      { key: 'list', value: 'kept too' }
    ]
    expect(await keeping.change({ key: null, value: null }, 'page')).toEqual(all)
    const answers = await Promise.all([
      keeping.change({ key: 'draft', value: null }, 'page'),
      keeping.change({ key: 'new', value: 'x' }, 'page'),
      keeping.change({ key: null, value: null }, 'page')
    ])
    expect(answers).toEqual([[all[0]], [{ key: 'new', value: null }], all])
    expect(heard).toEqual([])
    expect(storage()).toEqual({ draft: 'kept', list: 'kept too' })
    // A phone that takes nothing is not asked again for each of them.
    expect(device.state.writes).toBe(2)
    await expect(keeping.databases.remove('notes')).rejects.toMatchObject({ name: 'UnknownError' })
    expect(await valueIn(keeping, 'notes')).toBe('kept')
  })
})
