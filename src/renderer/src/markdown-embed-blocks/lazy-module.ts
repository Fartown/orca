import { useEffect, useSyncExternalStore } from 'react'

/**
 * Code only some documents need, loaded once per window with the first block that uses it:
 * undefined until it is there, null when it could not be loaded.
 */
export function lazyModule<Module>(load: () => Promise<Module>): {
  useModule: () => Module | null | undefined
  /** Loads it once more, for every block that waits; false when that fails too. */
  retry: () => Promise<boolean>
} {
  let loading: Promise<boolean> | null = null
  let loaded: Module | null | undefined
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  const start = (): Promise<boolean> => {
    loading ??= load()
      .then(
        (module) => (loaded = module),
        () => {
          loaded ??= null
          loading = null
        }
      )
      .then(() => {
        listeners.forEach((listener) => listener())
        return Boolean(loaded)
      })
    return loading
  }
  return {
    useModule: function useLazyModule() {
      useEffect(() => {
        if (loaded === undefined) {
          void start()
        }
      }, [])
      return useSyncExternalStore(subscribe, () => loaded)
    },
    retry: start
  }
}
