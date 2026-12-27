import { useSyncExternalStore, type RefObject } from 'react'

/** Documents that are searched now. */
const searched = new Set<Element>()
const listeners = new Set<() => void>()
const tell = (): void => Array.from(listeners).forEach((listener) => listener())

/** Has every drawing in `body` drawn, also far from the window, so that its words can be found. */
export function wantWords(body: Element): () => void {
  searched.add(body)
  tell()
  return () => {
    searched.delete(body)
    tell()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useWordsWanted = (ref: RefObject<Element | null>): boolean =>
  useSyncExternalStore(subscribe, () =>
    Array.from(searched).some((body) => ref.current !== null && body.contains(ref.current))
  )
