import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

/** A library preference: `'0'` turns automatic recommendation off, `'1'` on. */
export const LOCAL_TASK_AUTO_RECOMMEND_PREFERENCE_KEY = 'autoRecommend'
/** JSON `{ agentId, model?, thinkingLevel? }`; absent, the host follows its chat naming rule. */
export const LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY = 'recommendAgent'
/** Written by the host when it first watches sessions; sessions older than it are preexisting. */
export const LOCAL_TASK_RECOMMEND_SINCE_PREFERENCE_KEY = 'recommendSince'

/** `'0'` stops the host writing a summary when a session ends; absent (the default) writes one. */
export const LOCAL_TASK_CLOSE_SUMMARY_PREFERENCE_KEY = 'closeSummary'

export function isLocalTaskCloseSummaryOn(stored: string | null | undefined): boolean {
  return stored !== '0'
}

// Why exported alone: the accuracy evaluation may flip the default before release.
export const LOCAL_TASK_AUTO_RECOMMEND_DEFAULT = true

export function isLocalTaskAutoRecommendOn(stored: string | null | undefined): boolean {
  return stored === null || stored === undefined
    ? LOCAL_TASK_AUTO_RECOMMEND_DEFAULT
    : stored !== '0'
}

export const LocalTaskRecommendAgent = lazyZodSchema(() =>
  z.object({
    agentId: z.string().min(1).max(64),
    model: z.string().min(1).max(200).optional(),
    thinkingLevel: z.string().min(1).max(40).optional()
  })
)
export type LocalTaskRecommendAgent = z.infer<typeof LocalTaskRecommendAgent>

/** The stored agent choice, or null when unset or unreadable. */
export function parseLocalTaskRecommendAgent(
  stored: string | null | undefined
): LocalTaskRecommendAgent | null {
  if (!stored) {
    return null
  }
  try {
    const parsed = LocalTaskRecommendAgent.safeParse(JSON.parse(stored))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** The stored epoch milliseconds, or null when unset or unreadable. */
export function parseLocalTaskRecommendSince(stored: string | null | undefined): number | null {
  const since = stored ? Number(stored) : Number.NaN
  return Number.isFinite(since) && since > 0 ? since : null
}
