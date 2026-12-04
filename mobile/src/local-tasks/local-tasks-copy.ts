import { getMobileUiRevision, translate, type Translate } from '../i18n/mobile-i18n'
import { localTasksFailureCopy } from './local-tasks-failure-copy'
import { localTasksLibraryCopy } from './local-tasks-library-copy'
import { localTasksProjectCopy } from './local-tasks-project-copy'
import { localTasksTaskCopy } from './local-tasks-task-copy'
import { localTasksWorkCopy } from './local-tasks-work-copy'

function buildLocalTasksCopy(t: Translate = translate) {
  return {
    ...localTasksLibraryCopy(t),
    ...localTasksTaskCopy(t),
    ...localTasksProjectCopy(t),
    ...localTasksFailureCopy(t),
    work: localTasksWorkCopy(t),
    title: t('localTasks.title', 'Local tasks'),
    description: t('localTasks.description', 'Description'),
    now: t('localTasks.now', 'Now'),
    noProgress: t('localTasks.noProgress', 'No progress yet'),
    systemRecords: t('localTasks.systemRecords', 'System records'),
    prMergedRule: t('localTasks.prMergedRule', 'When a PR merges'),
    prMergedModes: {
      none: t('localTasks.prMergedModes.none', 'Keep the current status'),
      review: t('localTasks.prMergedModes.review', 'Move to review'),
      completed: t('localTasks.prMergedModes.completed', 'Complete the task')
    },
    acceptReview: t('localTasks.acceptReview', 'Accept'),
    rejectReview: t('localTasks.rejectReview', 'Send back'),
    rejectReason: t('localTasks.rejectReason', 'What needs fixing?'),
    dispatchPlaceholder: t('localTasks.dispatchPlaceholder', 'What should the agent do?'),
    dispatchButton: t('localTasks.dispatchButton', 'Start task'),
    dispatchRunOn: t('localTasks.dispatchRunOn', 'Run on'),
    dispatchNoSetup: t(
      'localTasks.dispatchNoSetup',
      'Choose a project with a repository to start work'
    ),
    dispatchHost: t('localTasks.dispatchHost', 'Host'),
    dispatchRepo: t('localTasks.dispatchRepo', 'Repository'),
    dispatchWorkspace: t('localTasks.dispatchWorkspace', 'Workspace'),
    dispatchTask: t('localTasks.dispatchTask', 'Task'),
    dispatchTarget: t('localTasks.dispatchTarget', 'Target'),
    dispatchChooseTarget: t('localTasks.dispatchChooseTarget', 'Choose a target')
  }
}

export type LocalTasksCopy = ReturnType<typeof buildLocalTasksCopy>

let built: { revision: number; t: Translate; copy: LocalTasksCopy } | undefined

// Rebuilt when the language changes, not per call: task cards ask for it several times per row.
export function localTasksCopy(t: Translate = translate): LocalTasksCopy {
  const revision = getMobileUiRevision()
  if (built?.revision !== revision || built.t !== t) {
    built = { revision, t, copy: buildLocalTasksCopy(t) }
  }
  return built.copy
}

export function formatLocalTaskAgo(copy: LocalTasksCopy, at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000)
  if (minutes < 1) {
    return copy.justNow
  }
  if (minutes < 60) {
    return copy.minutesAgo(minutes)
  }
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? copy.hoursAgo(hours) : copy.daysAgo(Math.floor(hours / 24))
}
