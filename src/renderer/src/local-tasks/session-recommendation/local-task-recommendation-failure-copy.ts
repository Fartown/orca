import { translate } from '@/i18n/i18n'
import type { LocalTaskFailure } from '../../../../shared/local-tasks/local-task-types'
import type { RecommendationFailure } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { describeLocalTaskFailure } from '../local-task-failure-copy'
import { LOCAL_TASK_RECOMMENDATION_FAILURE_CODES } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-failures'

/** A refused recommendation write, in the words the card or a toast shows. */
export function describeLocalTaskRecommendationWriteFailure(failure: LocalTaskFailure): string {
  if (failure.code === 'recommendation_busy') {
    return translate(
      'localTasks.recommend.failure.busy',
      'This session is already being analyzed. Try again when it finishes.'
    )
  }
  if (failure.code === 'recommendation_unavailable') {
    return translate(
      'localTasks.recommend.failure.unavailable',
      'The Orca that keeps this task library can’t analyze sessions right now.'
    )
  }
  return describeLocalTaskFailure(failure)
}

/**
 * Why an analysis produced nothing, said on the card. The host's codes are exhaustive here; text
 * generation's wire messages talk about commit messages, so they are never shown.
 */
export function describeLocalTaskRecommendationAnalysisFailure(
  failure: RecommendationFailure,
  hostLabel: string
): string {
  const code = LOCAL_TASK_RECOMMENDATION_FAILURE_CODES.find((known) => known === failure.code)
  const host = { host: hostLabel }
  switch (code) {
    case 'nothing_to_track':
      return translate(
        'localTasks.recommend.failure.nothingToTrack',
        'This conversation has no piece of work to track yet.'
      )
    case 'timeout':
      return translate(
        'localTasks.recommend.failure.timeout',
        'The agent on {{host}} gave no answer within 60 seconds.',
        host
      )
    case 'agent_not_found':
    case 'agent_unavailable':
    case 'agent_unsupported':
      return translate(
        'localTasks.recommend.failure.noAgent',
        'No agent that can run was found on {{host}}. Choose another one for this library in Settings → Local tasks.',
        host
      )
    case 'agent_start_failed':
      return translate(
        'localTasks.recommend.failure.startFailed',
        'The agent on {{host}} could not start.',
        host
      )
    case 'agent_failed':
      return translate(
        'localTasks.recommend.failure.agentFailed',
        'The agent on {{host}} stopped with an error.',
        host
      )
    case 'not_signed_in':
      return translate(
        'localTasks.recommend.failure.signedOut',
        'The agent on {{host}} is not signed in.',
        host
      )
    case 'invalid_output':
      return translate(
        'localTasks.recommend.failure.invalidOutput',
        'The agent’s answer was not a usable task suggestion.'
      )
    case 'no_project':
      return translate(
        'localTasks.recommend.failure.noProject',
        'This library has no task project for the session’s repository yet.'
      )
    case 'workspace_unavailable':
      return translate(
        'localTasks.recommend.failure.workspaceUnavailable',
        'The session’s workspace is not available on {{host}}.',
        host
      )
    case 'queue_dropped':
      return translate(
        'localTasks.recommend.failure.abandoned',
        'It waited in line too long and was dropped.'
      )
    case undefined:
      return translate(
        'localTasks.recommend.failure.unknown',
        'The analysis stopped without a result.'
      )
  }
}
