/**
 * @vitest-environment happy-dom
 */
import { runInThisContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectHtmlBox, type HtmlBoxKeeping } from './html-box-connection'
import { browserDatabases } from './html-box-databases'
import { GUEST_STORAGE } from './html-box-guest/guest-storage'
import {
  HTML_BOX_STORAGE_LIMIT,
  HTML_BOX_STORAGE_PREFIX,
  type HtmlBoxHostMessage
} from './html-box-messages'
import {
  changeHtmlBoxStorage,
  htmlBoxStorageRoom,
  readHtmlBoxStorage,
  subscribeHtmlBoxStorage
} from './html-box-storage'

/** The app's storage on a device that holds so many characters. */
class Device extends Map<string, string> {
  capacity = 5_000_000
  get length(): number {
    return this.size
  }
  key(index: number): string | null {
    return Array.from(this.keys())[index] ?? null
  }
  getItem(key: string): string | null {
    return this.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    const others = Array.from(this).filter(([other]) => other !== key)
    const used = others.reduce((total, [name, text]) => total + name.length + text.length, 0)
    if (used + key.length + value.length > this.capacity) {
      throw new DOMException('', 'QuotaExceededError')
    }
    this.set(key, value)
  }
  removeItem(key: string): void {
    this.delete(key)
  }
}

type Guest = {
  localStore: Storage
  hearStored: (message: HtmlBoxHostMessage) => void
  hearRoom: (message: HtmlBoxHostMessage) => void
}
const startGuest: (globals: object) => Guest = runInThisContext(
  `({ C, send, window, StorageEvent, document, define, addEventListener, dispatchEvent }) => {
    ${GUEST_STORAGE}
    return { localStore, hearStored, hearRoom }
  }`
)

const IN_ORDER: HtmlBoxKeeping = {
  change: changeHtmlBoxStorage,
  subscribe: subscribeHtmlBoxStorage,
  room: htmlBoxStorageRoom,
  databases: browserDatabases
}
/** As on a phone, whose store answers later. */
const LATER: HtmlBoxKeeping = {
  ...IN_ORDER,
  change: async (change, from) => {
    await new Promise(setImmediate)
    return changeHtmlBoxStorage(change, from)
  }
}

let device: Device
let pages = 0
const closers: (() => void)[] = []

/**
 * A page whose document is written and that runs from `start` on, again when it starts over; messages
 * between it and the app take a while, and are lost on it while it does not run.
 */
function writePage(keeping = IN_ORDER): { start: () => Storage; leave: () => void } {
  const channel = `page-${(pages += 1)}`
  const nothing = (): void => undefined
  let guest: Guest | null = null
  let leave = nothing
  const frameWindow = { name: '' }
  const send = (kind: string, fields: object = {}): void => {
    const data = { orcaHtmlBox: channel, kind, ...fields }
    setImmediate(() => window.dispatchEvent(new MessageEvent('message', { data })))
  }
  const hear = (message: HtmlBoxHostMessage): void => {
    if (message.kind === 'stored') {
      guest?.hearStored(message)
    } else if (message.kind === 'storage-room') {
      guest?.hearRoom(message)
    }
  }
  const frame = document.createElement('iframe')
  const postMessage = (message: HtmlBoxHostMessage): void => void setImmediate(hear, message)
  Object.defineProperty(frame, 'contentWindow', { value: { postMessage } })
  const connection = connectHtmlBox(
    frame,
    channel,
    { onMessage: nothing, onLeft: nothing },
    keeping
  )
  closers.push(connection.close)
  const C = {
    channel,
    storage: readHtmlBoxStorage(),
    storageRoom: htmlBoxStorageRoom(),
    storageLimit: HTML_BOX_STORAGE_LIMIT,
    storageKeyCost: HTML_BOX_STORAGE_PREFIX.length
  }
  return {
    start() {
      guest = startGuest({
        C,
        send,
        window: frameWindow,
        StorageEvent: class {},
        document: {},
        define: nothing,
        addEventListener: (type: string, listener: () => void) => {
          leave = type === 'pagehide' ? listener : leave
        },
        dispatchEvent: nothing
      })
      send('ready')
      return guest.localStore
    },
    leave() {
      leave()
      guest = null
    }
  }
}

const openPage = (keeping?: HtmlBoxKeeping): Storage => writePage(keeping).start()

/** Lets every message between the pages and the app arrive. */
async function allMessages(): Promise<void> {
  for (let step = 0; step < 10; step += 1) {
    await new Promise(setImmediate)
  }
}

const kept = (key: string): string | null => device.getItem(HTML_BOX_STORAGE_PREFIX + key)

describe('the storage of html-box pages', () => {
  beforeEach(() => {
    device = new Device()
    vi.stubGlobal('localStorage', device)
  })
  afterEach(() => {
    closers.splice(0).forEach((close) => close())
    vi.unstubAllGlobals()
  })

  it('refuses at once what the device has no room for, and takes it when there is room again', async () => {
    device.setItem('app', 'x'.repeat(device.capacity - 10_000))
    const page = openPage()
    page.setItem('draft', 'one')
    expect(() => page.setItem('draft', 'x'.repeat(20_000))).toThrow('exceeded the quota')
    expect(page.getItem('draft')).toBe('one')
    await allMessages()
    expect(kept('draft')).toBe('one')

    device.removeItem('app')
    expect(() => page.setItem('draft', 'x'.repeat(20_000))).toThrow('exceeded the quota')
    await allMessages()
    page.setItem('draft', 'x'.repeat(20_000))
    await allMessages()
    expect(kept('draft')).toHaveLength(20_000)
  })

  it('counts what a page fills the device with as the device does', async () => {
    device.setItem('app', 'x'.repeat(device.capacity - 50_000))
    const page = openPage()
    let count = 0
    const fill = (): void => {
      for (; count < 5_000; count += 1) {
        page.setItem(`${count}`, 'x')
      }
    }
    expect(fill).toThrow('exceeded the quota')
    await allMessages()
    expect(page).toHaveLength(count)
    expect(Object.keys(readHtmlBoxStorage())).toHaveLength(count)
    expect(count).toBeGreaterThan(2_500)
  })

  it('goes back to what is kept when the room was gone meanwhile', async () => {
    const page = openPage()
    page.setItem('draft', 'one')
    await allMessages()
    device.capacity = 100
    page.setItem('draft', 'x'.repeat(200))
    page.setItem('other', 'y'.repeat(200))
    page.removeItem('other')
    await allMessages()
    expect([page.getItem('draft'), kept('draft')]).toEqual(['one', 'one'])
    expect([page.getItem('other'), kept('other')]).toEqual([null, null])
    expect(() => page.setItem('draft', 'x'.repeat(200))).toThrow('exceeded the quota')
  })

  it('gives all of it back to a page that cleared it when that was not kept', async () => {
    let takes = true
    const keeping: HtmlBoxKeeping = {
      ...LATER,
      change: async (change, from) =>
        takes
          ? LATER.change(change, from)
          : Object.entries(readHtmlBoxStorage()).map(([key, value]) => ({ key, value }))
    }
    const [page, other] = [openPage(keeping), openPage(keeping)]
    page.setItem('one', '1')
    page.setItem('two', '2')
    await allMessages()
    takes = false
    page.clear()
    await allMessages()
    expect(Object.entries(page)).toEqual([
      ['one', '1'],
      ['two', '2']
    ])
    takes = true
    other.setItem('one', 'newer')
    await allMessages()
    expect(page.getItem('one')).toBe('newer')
  })

  it.each([
    ['at once', IN_ORDER],
    ['later', LATER]
  ])('tells a page that starts what changed before it was there, kept %s', async (_, keeping) => {
    const other = openPage(keeping)
    other.setItem('gone', 'old')
    other.setItem('shared', 'old')
    await allMessages()
    const written = writePage(keeping)
    other.clear()
    other.setItem('shared', 'new')
    await allMessages()
    const page = written.start()
    await allMessages()
    expect(Object.entries(page)).toEqual([['shared', 'new']])

    page.setItem('own', 'one')
    page.setItem('shared', 'its own')
    written.leave()
    await allMessages()
    other.setItem('shared', 'newer')
    await allMessages()
    const again = written.start()
    again.setItem('own', 'two')
    await allMessages()
    expect(Object.entries(again).toSorted()).toEqual([
      ['own', 'two'],
      ['shared', 'newer']
    ])
    expect(Object.entries(readHtmlBoxStorage()).toSorted()).toEqual(
      Object.entries(again).toSorted()
    )
  })

  it.each([
    ['at once', IN_ORDER],
    ['later', LATER]
  ])('has every page end with what is kept, kept %s', async (_, keeping) => {
    const [one, other] = [openPage(keeping), openPage(keeping)]
    one.setItem('shared', 'from one')
    other.setItem('shared', 'from the other')
    other.setItem('own', 'stays')
    one.clear()
    one.setItem('last', 'from one')
    other.setItem('last', 'from the other')
    await allMessages()
    const all = Object.entries(readHtmlBoxStorage()).toSorted()
    expect(all.length).toBeGreaterThan(0)
    expect(Object.entries(one).toSorted()).toEqual(all)
    expect(Object.entries(other).toSorted()).toEqual(all)
  })
})
