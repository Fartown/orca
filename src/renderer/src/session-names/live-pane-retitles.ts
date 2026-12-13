import type { AppState } from '@/store/types'
import type { LiveTabTitleStore } from '@/store/keyed-subscriptions/live-tab-title-store'

type PaneTitlesByTabId = AppState['runtimePaneTitlesByTabId']

export type LivePaneRetitleListener = (
  current: PaneTitlesByTabId,
  previous: PaneTitlesByTabId
) => void

/** A title that changes only its text (TRAE's `/rename` keeps status and identity) is written to the
 *  live title layer, never to `runtimePaneTitlesByTabId`; report those writes like committed ones. */
export function subscribeLivePaneRetitles(
  live: LiveTabTitleStore,
  getCommitted: () => PaneTitlesByTabId | undefined,
  listener: LivePaneRetitleListener
): () => void {
  const lastSeen = new Map<string, Record<number, string>>()
  return live.subscribeAny((changedTabIds, source) => {
    if (!changedTabIds) {
      lastSeen.clear()
      return
    }
    let current: PaneTitlesByTabId | null = null
    let previous: PaneTitlesByTabId | null = null
    for (const tabId of changedTabIds) {
      const titles = live.paneTitles.get(tabId)
      const prior = lastSeen.get(tabId) ?? getCommitted()?.[tabId]
      if (titles === undefined) {
        // A committed write cleared the live layer; the store subscriber already saw it.
        lastSeen.delete(tabId)
        continue
      }
      lastSeen.set(tabId, titles)
      if (source === 'live' && prior !== titles) {
        current ??= {}
        previous ??= {}
        current[tabId] = titles
        previous[tabId] = prior ?? {}
      }
    }
    if (current && previous) {
      listener(current, previous)
    }
  })
}
