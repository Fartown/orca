import { useEffect, useSyncExternalStore } from 'react'
import { loadBoard } from './load-board'

type BoardModule = Awaited<ReturnType<typeof loadBoard>>

let loading: Promise<void> | null = null
// Null once it could not be loaded; undefined until then.
let loaded: BoardModule | null | undefined
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The canvas's code, loaded once per window with the first drawing a document shows. */
export function useBoardModule(): BoardModule | null | undefined {
  useEffect(() => {
    loading ??= loadBoard()
      .then(
        (module) => (loaded = module),
        () => (loaded = null)
      )
      .then(() => listeners.forEach((listener) => listener()))
  }, [])
  return useSyncExternalStore(subscribe, () => loaded)
}
