import { LOCAL_TASK_SOURCE_HIDDEN_PREFERENCE_KEY } from '../../../shared/local-tasks/local-task-source-visibility'
import { LOCAL_TASK_CARD_SHOW_PREFERENCE_KEY } from '../../../shared/local-tasks/local-task-card-display'
import {
  LOCAL_TASK_DISPATCHER_PANE_PREFERENCE_KEY,
  LOCAL_TASK_DISPATCHER_SESSION_PREFERENCE_KEY
} from '../../../shared/local-tasks/local-task-dispatcher-workspace'
import {
  LOCAL_TASK_AUTO_RECOMMEND_PREFERENCE_KEY,
  LOCAL_TASK_CLOSE_SUMMARY_PREFERENCE_KEY,
  LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-preferences'
export {
  LOCAL_TASK_DISPATCHER_PANE_PREFERENCE_KEY,
  LOCAL_TASK_DISPATCHER_SESSION_PREFERENCE_KEY
} from '../../../shared/local-tasks/local-task-dispatcher-workspace'

/** Desktop UI choices kept in the task library's preferences, so they follow the library. */
export const LOCAL_ACTIVE_PREFERENCE_KEY = 'taskPageLocalActive'
export const GROUP_BY_PREFERENCE_KEY = 'taskPageGroupBy'
export const SORT_BY_PREFERENCE_KEY = 'taskPageSortBy'
/** `'0'` while sidebar cards hide the task chip; absent (the default) shows it. */
export const CARD_SHOW_LOCAL_TASK_PREFERENCE_KEY = LOCAL_TASK_CARD_SHOW_PREFERENCE_KEY

/** The dispatcher's pane, so a restart finds the same dispatcher (REQ-030). */
export const LOCAL_TASK_DISPATCHER_HOST_PREFERENCE_KEY = 'dispatcher.host'

/** `'0'` while Orca must not wake the dispatcher; absent (the default) wakes it (REQ-031). */
export const LOCAL_TASK_DISPATCHER_WAKE_PREFERENCE_KEY = 'dispatcher.wake'

export {
  LOCAL_TASK_AUTO_RECOMMEND_PREFERENCE_KEY,
  LOCAL_TASK_CLOSE_SUMMARY_PREFERENCE_KEY,
  LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY
}

/** Read from every library that offers recommendations, not only the page's own. */
export const LOCAL_TASK_RECOMMENDATION_PREFERENCE_KEYS = [
  LOCAL_TASK_AUTO_RECOMMEND_PREFERENCE_KEY,
  LOCAL_TASK_CLOSE_SUMMARY_PREFERENCE_KEY,
  LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY
]

export const LOCAL_TASK_PREFERENCE_KEYS = [
  LOCAL_TASK_DISPATCHER_PANE_PREFERENCE_KEY,
  LOCAL_TASK_DISPATCHER_SESSION_PREFERENCE_KEY,
  LOCAL_TASK_DISPATCHER_HOST_PREFERENCE_KEY,
  LOCAL_TASK_DISPATCHER_WAKE_PREFERENCE_KEY,
  LOCAL_ACTIVE_PREFERENCE_KEY,
  GROUP_BY_PREFERENCE_KEY,
  SORT_BY_PREFERENCE_KEY,
  LOCAL_TASK_SOURCE_HIDDEN_PREFERENCE_KEY,
  CARD_SHOW_LOCAL_TASK_PREFERENCE_KEY,
  'sidebarTaskMode',
  'openTasksOnLaunch',
  'taskBrief',
  'sessionSend',
  'dispatchLastProject',
  ...LOCAL_TASK_RECOMMENDATION_PREFERENCE_KEYS
]
