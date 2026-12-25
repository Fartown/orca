import { BoundedMap } from '../../shared/collections/bounded-map'

/** How long a phone that lost its connection has to come back. */
const HELD_MS = 60_000
const HELD_MAX_BYTES = 64 * 1024 * 1024

/** What a phone sent or is to get, for as long as no minute goes by without the phone asking for it. */
export function holdForPhone<Value>(sizeOf: (value: Value) => number) {
  const held = new BoundedMap<string, { value: Value; expires: NodeJS.Timeout }>({
    maxEntries: 1000,
    maxBytes: HELD_MAX_BYTES,
    sizeOf: ({ value }) => sizeOf(value),
    onEvict: ({ expires }) => clearTimeout(expires)
  })
  const drop = (key: string): void => {
    clearTimeout(held.peek(key)?.expires)
    held.delete(key)
  }
  return {
    drop,
    get(key: string): Value | undefined {
      const found = held.get(key)
      found?.expires.refresh()
      return found?.value
    },
    set(key: string, value: Value): void {
      drop(key)
      held.set(key, { value, expires: setTimeout(drop, HELD_MS, key).unref() })
    }
  }
}
