import { createContext, useContext, useEffect } from 'react'
import type { LocalTaskRecommendation } from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { MobileSessionTab } from '../../session/tabs/mobile-session-tabs'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import {
  localTaskRecommendationAwaitsAnswer,
  localTaskRecommendationForTab
} from './local-task-recommendation-view'

/** Whether the open tab has a recommendation waiting; false outside a session route. */
export const LocalTaskRecommendationWaitingContext = createContext(false)

/** Reports, from the mounted receipt, whether the open tab's recommendation waits on the user. */
export function usePublishRecommendationWaiting(
  recommendations: readonly LocalTaskRecommendation[] | null | undefined,
  tab: MobileSessionTab | null,
  onChange: ((waiting: boolean) => void) | undefined
): void {
  const waiting = localTaskRecommendationAwaitsAnswer(
    localTaskRecommendationForTab(recommendations, tab)
  )
  useEffect(() => {
    onChange?.(waiting)
  }, [onChange, waiting])
  useEffect(() => () => onChange?.(false), [onChange])
}

/** The session header's "…" badge: one while the open tab has a recommendation waiting. */
export function useLocalTaskRecommendationBadge(): { count: number; color: string } | undefined {
  const waiting = useContext(LocalTaskRecommendationWaitingContext)
  const colors = useMobileColors()
  return waiting ? { count: 1, color: colors.accentBlue } : undefined
}
