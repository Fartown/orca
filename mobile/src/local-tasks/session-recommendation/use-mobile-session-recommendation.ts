import { useMemo } from 'react'
import { useWorkspaceExecutionHost } from '../../navigation/workspace-execution-host'
import type { MobileSessionTab } from '../../session/tabs/mobile-session-tabs'
import { localTaskEndpointFor } from '../local-task-endpoint'
import { useLocalTaskSessionStrip } from '../use-local-task-session-strip'
import { localTaskRecommendationForTab } from './local-task-recommendation-view'

type SessionRoute = {
  hostId: string | undefined
  worktreeId: string
  activeSessionTab: MobileSessionTab | null | undefined
}

/**
 * The open tab's task line and its recommendation, from the library of the Orca the workspace runs
 * on. Nothing is analyzed on the phone: it shows what that host decided, as last read, and an
 * older host without recommendations shows none.
 */
export function useMobileSessionRecommendation(route: SessionRoute) {
  const executionHost = useWorkspaceExecutionHost()
  const endpoint = useMemo(() => localTaskEndpointFor(executionHost), [executionHost])
  const activeTab = route.activeSessionTab ?? null
  const strip = useLocalTaskSessionStrip(route.hostId, endpoint, {
    worktreeId: route.worktreeId,
    activeSessionTab: activeTab
  })
  const recommendation = localTaskRecommendationForTab(strip.data?.recommendations, activeTab)
  return { strip, endpoint, activeTab, recommendation }
}
