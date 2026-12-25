import { decodeBase64Bytes, encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'

/**
 * JSON for whatever a page puts in a database. Plain values stand for themselves; anything else is a
 * list that starts with a letter for what it is.
 */
export async function toKeptValue(value: unknown): Promise<unknown> {
  const files: Promise<void>[] = []
  const written = write(value, [], files)
  await Promise.all(files)
  return written
}

const LISTS = {
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
  BigInt64Array,
  BigUint64Array,
  DataView
}
const isListName = (name: unknown): name is keyof typeof LISTS =>
  typeof name === 'string' && Object.hasOwn(LISTS, name)

function writeFile(file: Blob, files: Promise<void>[]): unknown[] {
  const written: unknown[] = ['f', '', file.type]
  if (file instanceof File) {
    written.push(file.name, file.lastModified)
  }
  const fill = async (): Promise<void> => {
    written[1] = encodeBase64Bytes(new Uint8Array(await file.arrayBuffer()))
  }
  files.push(fill())
  return written
}

function write(value: unknown, above: readonly object[], files: Promise<void>[]): unknown {
  if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0))) {
    return ['n', Object.is(value, -0) ? '-0' : String(value)]
  }
  if (value === undefined) {
    return ['u']
  }
  if (typeof value === 'bigint') {
    return ['i', String(value)]
  }
  if (typeof value !== 'object' || value === null) {
    return value
  }
  if (above.includes(value)) {
    throw new DOMException('A value that contains itself cannot be kept.', 'DataCloneError')
  }
  const inner = (each: unknown): unknown => write(each, [...above, value], files)
  if (Array.isArray(value)) {
    return ['a', ...Array.from(value, inner)]
  }
  if (value instanceof Date) {
    return ['d', value.getTime()]
  }
  if (value instanceof Map) {
    return ['m', ...Array.from(value, ([key, each]) => [inner(key), inner(each)])]
  }
  if (value instanceof Set) {
    return ['s', ...Array.from(value, inner)]
  }
  if (value instanceof RegExp) {
    return ['r', value.source, value.flags]
  }
  if (value instanceof Blob) {
    return writeFile(value, files)
  }
  if (value instanceof ArrayBuffer) {
    return ['b', encodeBase64Bytes(new Uint8Array(value))]
  }
  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    return ['t', encodeBase64Bytes(bytes), value.constructor.name]
  }
  return ['o', Object.fromEntries(Object.entries(value).map(([key, each]) => [key, inner(each)]))]
}

const bytesOf = (text: unknown): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(decodeBase64Bytes(String(text)))

export function fromKeptValue(written: unknown): unknown {
  if (!Array.isArray(written)) {
    return written
  }
  const [kind, ...parts]: unknown[] = written
  const [first, second, third, fourth] = parts
  switch (kind) {
    case 'n':
      return Number(first)
    case 'i':
      return BigInt(String(first))
    case 'a':
      return parts.map(fromKeptValue)
    case 'd':
      return new Date(typeof first === 'number' ? first : Number.NaN)
    case 'm':
      return new Map(
        parts.map((pair) => {
          const [key, each]: unknown[] = Array.isArray(pair) ? pair : []
          return [fromKeptValue(key), fromKeptValue(each)]
        })
      )
    case 's':
      return new Set(parts.map(fromKeptValue))
    case 'r':
      return new RegExp(String(first), String(second))
    case 'b':
      return bytesOf(first).buffer
    case 't':
      return isListName(second)
        ? Reflect.construct(LISTS[second], [bytesOf(first).buffer])
        : undefined
    case 'f': {
      const type = String(second)
      return third === undefined
        ? new Blob([bytesOf(first)], { type })
        : new File([bytesOf(first)], String(third), { type, lastModified: Number(fourth) })
    }
    case 'o':
      return Object.fromEntries(
        Object.entries(first ?? {}).map(([key, each]) => [key, fromKeptValue(each)])
      )
    default:
      return undefined
  }
}
