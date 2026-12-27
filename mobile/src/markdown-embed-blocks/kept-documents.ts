import { createContext } from 'react'
import { nextMountedTerminalHandles } from '../terminal/session/pane-layout/mounted-terminal-lru'

/** What a document knows of the tab it is in. */
export type KeptDocumentPlace = {
  /** Its tab is the one the reader looks at. */
  isShown: boolean
  /** Says whether the document has something in it that starts over when it is drawn anew. */
  keep: (isWorth: boolean) => void
}

export const KeptDocumentContext = createContext<KeptDocumentPlace>({
  isShown: true,
  keep: () => undefined
})

type Reader = { tabId: string; onAsked: () => void }
const readers = new Set<Reader>()

/** The files that are shown in a document are asked for with it: they change when it does not. */
export function tellDocumentAsked(tabId: string): void {
  readers.forEach((reader) => reader.tabId === tabId && reader.onAsked())
}

export function onDocumentAsked(tabId: string, onAsked: () => void): () => void {
  const reader = { tabId, onAsked }
  readers.add(reader)
  return () => void readers.delete(reader)
}

/**
 * The documents that stay mounted, the last one seen first: the one that is shown, and those before
 * it that are worth it and whose tabs are open. As many as there are of terminals.
 */
export function documentsToKeep(
  mounted: readonly string[],
  {
    shown,
    worth,
    open
  }: { shown: string | null; worth: ReadonlySet<string>; open: readonly string[] }
): readonly string[] {
  const visible = shown === null ? [] : [shown]
  return nextMountedTerminalHandles(mounted, visible, [
    ...visible,
    ...open.filter((id) => worth.has(id))
  ])
}
