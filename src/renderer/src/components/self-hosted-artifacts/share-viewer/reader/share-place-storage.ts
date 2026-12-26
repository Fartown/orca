import { z } from 'zod'
import { shareKey } from './share-key'

/** A place in a document: so many pixels below a heading, or from the start of it. */
const SavedPlace = z.object({
  id: z.string().nullable(),
  offset: z.number(),
  /** How much was read, of a hundred. */
  progress: z.number()
})
export type SavedPlace = z.infer<typeof SavedPlace>

const storageKey = (relativePath: string): string =>
  `orca.shareViewer.place:${shareKey(relativePath)}`

/** That of this tab is for a reload and "back"; that of the browser is what to go on from. */
export function readSharePlace(storage: Storage, relativePath: string): SavedPlace | null {
  try {
    const parsed = SavedPlace.safeParse(
      JSON.parse(storage.getItem(storageKey(relativePath)) ?? 'null')
    )
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function saveSharePlace(relativePath: string, place: SavedPlace): void {
  try {
    const value = JSON.stringify(place)
    sessionStorage.setItem(storageKey(relativePath), value)
    localStorage.setItem(storageKey(relativePath), value)
  } catch {
    // It starts at the top the next time.
  }
}

/** Whether the document that opens next is one that the reader comes back to. */
let isReturning = performance
  .getEntriesByType('navigation')
  .some((entry) => 'type' in entry && (entry.type === 'reload' || entry.type === 'back_forward'))

export function markShareReturn(): void {
  isReturning = true
}

export function takeShareReturn(): boolean {
  const was = isReturning
  isReturning = false
  return was
}
