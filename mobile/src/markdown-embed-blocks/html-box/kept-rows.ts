import { createCoalescingKeyedRunner } from '../../../../src/shared/concurrency/coalescing-keyed-runner'
import {
  decodeDeviceStoreValue,
  encodeDeviceStoreValue
} from '../../device-store/device-store-value-codec'
import {
  readPageDeviceStore,
  type PageDeviceStore,
  type PageDeviceStoreWriteOp
} from '../../mobile-web-shell/bridge/page-storage/page-device-store'

/** Room of its own that pages may fill; the phone empties it before it would run out of space. */
const TABLE = 'cache'
/** Of base64, whole groups of four. */
const PART_CHARS = 512_000
const PARTS_MAX = 16

/** Values go under one of two names in turn, so an unfinished write never spoils the one before. */
type Head = { turn: 'a' | 'b'; parts: number }

const heads = new Map<string, Head | null>()
const writes = createCoalescingKeyedRunner<void>()

function deviceStore(): PageDeviceStore | null {
  const store = readPageDeviceStore()
  return store?.available() ? store : null
}

const rowName = (name: string): string => `html-box/${name}`
const partNames = (name: string, { turn, parts }: Head): string[] =>
  Array.from({ length: parts }, (_, index) => `${rowName(name)}/${turn}${index}`)

function readHead(row: string | null | undefined): Head | null {
  const value: unknown = row ? decodeDeviceStoreValue(row) : null
  return typeof value === 'object' &&
    value !== null &&
    'turn' in value &&
    'parts' in value &&
    (value.turn === 'a' || value.turn === 'b') &&
    typeof value.parts === 'number'
    ? { turn: value.turn, parts: value.parts }
    : null
}

/** What is kept under a name on this phone, for the computer the page came from; null for nothing. */
export async function readKeptRows(name: string): Promise<unknown> {
  const store = deviceStore()
  const read = await store?.read(TABLE, [rowName(name)])
  if (!store || read?.status !== 'ok') {
    return null
  }
  const head = readHead(read.values[0])
  heads.set(name, head)
  const parts = head ? await store.read(TABLE, partNames(name, head)) : null
  if (parts?.status !== 'ok' || parts.values.some((part) => part === null)) {
    return null
  }
  return decodeDeviceStoreValue(parts.values.join('')) ?? null
}

async function writeRows(name: string, value: unknown): Promise<void> {
  const store = deviceStore()
  if (!store) {
    return
  }
  const put = async (ops: PageDeviceStoreWriteOp[]): Promise<void> => {
    const result = await store.write(TABLE, ops)
    if (!result.written) {
      throw new DOMException('The phone had no room for it.', 'QuotaExceededError')
    }
  }
  const old = heads.get(name) ?? null
  const dropOld = old ? partNames(name, old).map((key) => ({ key, value: null })) : []
  if (value === null) {
    await put([{ key: rowName(name), value: null }, ...dropOld])
    heads.set(name, null)
    return
  }
  const text = encodeDeviceStoreValue(value)
  const head: Head = {
    turn: old?.turn === 'a' ? 'b' : 'a',
    parts: Math.ceil(text.length / PART_CHARS)
  }
  if (head.parts > PARTS_MAX) {
    throw new DOMException('A page may keep no more than this.', 'QuotaExceededError')
  }
  const parts = partNames(name, head).map((key, index) => ({
    key,
    value: text.slice(index * PART_CHARS, (index + 1) * PART_CHARS)
  }))
  const headRow = { key: rowName(name), value: encodeDeviceStoreValue(head) }
  if (parts.length === 1) {
    // Goes to the phone in one piece, which is kept whole or not at all.
    await put([...parts, headRow, ...dropOld])
    heads.set(name, head)
    return
  }
  await put(parts)
  await put([headRow])
  heads.set(name, head)
  if (dropOld.length > 0) {
    await put(dropOld)
  }
}

/** Keeps what `read` answers when its turn comes; changes made meanwhile go in one write. */
export function keepRows(name: string, read: () => Promise<unknown>): Promise<void> {
  return writes(name, 'write', async () => writeRows(name, await read()))
}
