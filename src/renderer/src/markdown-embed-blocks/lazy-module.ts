import { useEffect, useSyncExternalStore } from 'react'

/**
 * Code only some documents need, loaded once per window with the first block that uses the hook:
 * undefined until it is there, null when it could not be loaded.
 */
export function lazyModule<Module>(load: () => Promise<Module>): () => Module | null | undefined {
  let loading: Promise<void> | null = null
  let loaded: Module | null | undefined
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  return function useLazyModule() {
    useEffect(() => {
      loading ??= load()
        .then(
          (module) => (loaded = module),
          () => (loaded = null)
        )
        .then(() => listeners.forEach((listener) => listener()))
    }, [])
    return useSyncExternalStore(subscribe, () => loaded)
  }
}
