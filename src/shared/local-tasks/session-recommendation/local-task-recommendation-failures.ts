/** Why an analysis ended without a recommendation; each code has its own card copy. */
export const LOCAL_TASK_RECOMMENDATION_FAILURE_CODES = [
  /** The conversation only asked or chatted; not an error, but no recommendation either. */
  'nothing_to_track',
  'invalid_output',
  'no_project',
  'workspace_unavailable',
  'timeout',
  'agent_not_found',
  'agent_start_failed',
  'agent_unsupported',
  'agent_unavailable',
  'not_signed_in',
  'agent_failed',
  'queue_dropped'
] as const
export type LocalTaskRecommendationFailureCode =
  (typeof LOCAL_TASK_RECOMMENDATION_FAILURE_CODES)[number]

/**
 * The failure a session's chip and card show. An automatic analysis that found only questions is
 * not a failure to the user; one they asked for says so, or the click would seem to do nothing.
 */
export function localTaskRecommendationShownFailure(row: {
  origin: string
  failure: { code: string; message: string } | null
}): { code: string; message: string } | null {
  if (row.failure?.code === 'nothing_to_track' && row.origin === 'auto') {
    return null
  }
  return row.failure
}
