import type { LocalTaskFailure } from '../../../../shared/local-tasks/local-task-types'
import {
  LocalTaskRecommendationCancel,
  LocalTaskRecommendationConfirm,
  LocalTaskRecommendationDismiss,
  LocalTaskRecommendationRebind,
  LocalTaskRecommendationEdit,
  LocalTaskRecommendationGenerate,
  LocalTaskRecommendationResolveSuggestion,
  LocalTaskRecommendationSeed,
  LocalTaskRecommendationsList
} from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { localTasksReadiness } from '../../../local-tasks/local-tasks-readiness'
import { isDesktopClientCaller, sourceOf } from '../../../local-tasks/local-tasks-rpc-caller'
import type { LocalTaskRecommendationService } from '../../../local-tasks/session-recommendation/local-task-recommendation-service'
import { getPublishedHostDescriptor } from '../../hosts/platform-probe/host-descriptor'
import { defineMethod } from '../core'

const DESKTOP_ONLY: LocalTaskFailure = { ok: false, code: 'desktop_only' }

/** Only a desktop knows it just forked or handed off a session; a phone launches neither. */
export const LOCAL_TASK_RECOMMENDATION_DESKTOP_ONLY_METHODS: readonly string[] = [
  'localTasks.recommendations.seed'
]

function recommendations(): LocalTaskRecommendationService {
  return localTasksReadiness.requireService().recommendations
}

export const LOCAL_TASK_RECOMMENDATION_METHODS = [
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.list',
    params: LocalTaskRecommendationsList,
    handler: () => recommendations().list()
  }),
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.generate',
    params: LocalTaskRecommendationGenerate,
    handler: (params) => recommendations().generate(params)
  }),
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.cancel',
    params: LocalTaskRecommendationCancel,
    handler: (params) => recommendations().cancel(params)
  }),
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.edit',
    params: LocalTaskRecommendationEdit,
    handler: (params) => recommendations().edit(params)
  }),
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.confirm',
    params: LocalTaskRecommendationConfirm,
    handler: (params, context) =>
      recommendations().confirm(
        params,
        sourceOf(context),
        getPublishedHostDescriptor(context.runtime.getRuntimeId())?.installationId
      )
  }),
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.dismiss',
    params: LocalTaskRecommendationDismiss,
    handler: (params) => recommendations().dismiss(params)
  }),
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.rebind',
    params: LocalTaskRecommendationRebind,
    handler: (params) => recommendations().rebind(params)
  }),
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.resolveSuggestion',
    params: LocalTaskRecommendationResolveSuggestion,
    handler: (params, context) => recommendations().resolveSuggestion(params, sourceOf(context))
  }),
  defineMethod({
    permission: 'workspace',
    share: 'not-shared',
    name: 'localTasks.recommendations.seed',
    params: LocalTaskRecommendationSeed,
    handler: (params, context) =>
      isDesktopClientCaller(context) ? recommendations().seed(params) : DESKTOP_ONLY
  })
]
