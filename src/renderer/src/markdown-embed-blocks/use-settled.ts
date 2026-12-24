import { useEffect, useState } from 'react'

/** Follows `value`, but only once it has stopped changing for a while, as text being typed does. */
export function useSettled<Value>(value: Value, afterMs: number): Value {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    if (Object.is(value, settled)) {
      return
    }
    const timer = window.setTimeout(() => setSettled(value), afterMs)
    return () => window.clearTimeout(timer)
  }, [afterMs, settled, value])
  return settled
}
