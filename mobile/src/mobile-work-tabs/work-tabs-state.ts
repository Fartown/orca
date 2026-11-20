export type WorkTabId = 'sessions' | 'tasks' | 'projects'

export const WORK_TAB_ORDER: readonly WorkTabId[] = ['sessions', 'tasks', 'projects']

export const DEFAULT_WORK_TAB: WorkTabId = 'sessions'

/** Tabs mount on first visit and stay mounted, so scroll, segment and the tasks page survive a switch. */
export function withVisitedTab(
  visited: ReadonlySet<WorkTabId>,
  tab: WorkTabId
): ReadonlySet<WorkTabId> {
  return visited.has(tab) ? visited : new Set([...visited, tab])
}

/** First run (no desktop paired) keeps the home's pairing screen; tabs need a desktop to show. */
export function showsWorkTabs(catalog: { loaded: boolean; hostCount: number }): boolean {
  return catalog.loaded && catalog.hostCount > 0
}
