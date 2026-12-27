import { runKeyedSerializedOperation } from '../../../../src/shared/concurrency/keyed-serialized-operations'
import {
  decodeDeviceStoreValue,
  encodeDeviceStoreValue
} from '../../device-store/device-store-value-codec'
import {
  readPageDeviceStore,
  type PageDeviceStore
} from '../../mobile-web-shell/bridge/page-storage/page-device-store'

/** Room of its own that pages may fill; the phone empties it before it would run out of space. */
const TABLE = 'cache'
/** Of base64, whole groups of four. */
const PART_CHARS = 512_000
const PARTS_MAX = 16

/** Values go in one of two places in turn, so a write that fails halfway leaves the one before it whole. */
const TURNS = ['a', 'b'] as const
type Turn = (typeof TURNS)[number]
/** What is in one of the two: the `count`th value under its name, in so many parts. */
type Head = { turn: Turn; count: number; parts: number }

/** Null for a name nothing is kept under. */
const heads = new Map<string, Head | null>()
/** A read in the middle of a write would find the parts of two values. */
const queues = new Map<string, Promise<void>>()

// A name may be anything. It goes last, or the parts under one name could be the head of another.
const headKey = (name: string, turn: Turn): string => `html-box/${turn}/${name}`
const partKeys = (name: string, turn: Turn, parts: number): string[] =>
  Array.from({ length: parts }, (_, index) => `html-box-part/${turn}${index}/${name}`)
const erasing = (keys: string[]) => keys.map((key) => ({ key, value: null }))

function deviceStore(): PageDeviceStore | null {
  const store = readPageDeviceStore()
  return store?.available() ? store : null
}

async function readRows(store: PageDeviceStore, keys: string[]): Promise<(string | null)[]> {
  const read = await store.read(TABLE, keys)
  if (read.status !== 'ok') {
    throw new DOMException('The phone did not say what is kept here.', 'UnknownError')
  }
  return Array.from(read.values)
}

async function writeRows(rows: { key: string; value: string | null }[]): Promise<void> {
  const result = await deviceStore()?.write(TABLE, rows)
  if (!result?.written) {
    const isFull = result?.refusal === 'over-cap' || result?.refusal === 'too-large'
    throw new DOMException(
      'The phone did not keep it.',
      isFull ? 'QuotaExceededError' : 'UnknownError'
    )
  }
}

function readHead(turn: Turn, row: string | null): Head | null {
  const value: unknown = row === null ? null : decodeDeviceStoreValue(row)
  return typeof value === 'object' &&
    value !== null &&
    'count' in value &&
    'parts' in value &&
    typeof value.count === 'number' &&
    typeof value.parts === 'number'
    ? { turn, count: value.count, parts: value.parts }
    : null
}

async function read(name: string): Promise<unknown> {
  const store = deviceStore()
  if (!store) {
    return null
  }
  const rows = await readRows(
    store,
    TURNS.map((turn) => headKey(name, turn))
  )
  const found = TURNS.map((turn, index) => readHead(turn, rows[index] ?? null))
    .filter((head) => head !== null)
    .sort((one, other) => other.count - one.count)
  for (const head of found) {
    const parts = await readRows(store, partKeys(name, head.turn, head.parts))
    const value = parts.includes(null) ? undefined : decodeDeviceStoreValue(parts.join(''))
    if (value !== undefined) {
      heads.set(name, head)
      return value
    }
  }
  if (rows.some((row) => row !== null)) {
    // As browsers do: the page is told once that it is lost, and the next time it starts over.
    await erase(name).catch(() => undefined)
    throw new DOMException('What was kept here is broken.', 'UnknownError')
  }
  heads.set(name, null)
  return null
}

async function write(name: string, value: unknown): Promise<void> {
  if (!heads.has(name)) {
    await read(name)
  }
  const old = heads.get(name) ?? null
  const text = encodeDeviceStoreValue(value)
  const head: Head = {
    turn: old?.turn === 'a' ? 'b' : 'a',
    count: (old?.count ?? 0) + 1,
    parts: Math.ceil(text.length / PART_CHARS)
  }
  if (head.parts > PARTS_MAX) {
    throw new DOMException('A page may keep no more than this.', 'QuotaExceededError')
  }
  const parts = partKeys(name, head.turn, head.parts).map((key, index) => ({
    key,
    value: text.slice(index * PART_CHARS, (index + 1) * PART_CHARS)
  }))
  const { count } = head
  const headRow = {
    key: headKey(name, head.turn),
    value: encodeDeviceStoreValue({ count, parts: head.parts })
  }
  if (parts.length > 1) {
    await writeRows(parts)
    await writeRows([headRow])
  } else {
    await writeRows([...parts, headRow])
  }
  heads.set(name, head)
  if (old) {
    // The new value is kept whether or not the old one can be cleared away.
    const left = [headKey(name, old.turn), ...partKeys(name, old.turn, old.parts)]
    await writeRows(erasing(left)).catch(() => undefined)
  }
}

async function erase(name: string): Promise<void> {
  await writeRows(erasing(TURNS.map((turn) => headKey(name, turn))))
  heads.set(name, null)
  // Nothing leads to the parts any more.
  const left = TURNS.flatMap((turn) => partKeys(name, turn, PARTS_MAX))
  await writeRows(erasing(left)).catch(() => undefined)
}

/**
 * What is kept under a name on this phone, for the computer the page came from; null for nothing.
 * Rejects when that cannot be told: it must not be taken for nothing, and written over.
 */
export function readKeptRows(name: string): Promise<unknown> {
  return runKeyedSerializedOperation(queues, name, () => read(name))
}

/** Rejects when it could not be kept; what was there before then still is. */
export function writeKeptRows(name: string, value: unknown): Promise<void> {
  return runKeyedSerializedOperation(queues, name, () => write(name, value))
}

/** Rejects when it is still there. */
export function eraseKeptRows(name: string): Promise<void> {
  return runKeyedSerializedOperation(queues, name, () => erase(name))
}
