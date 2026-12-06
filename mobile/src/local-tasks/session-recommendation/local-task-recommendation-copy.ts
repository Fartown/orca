import type { Translate } from '../../i18n/mobile-i18n'
import type { LocalTaskFormMode } from '../local-task-form-state'

/** What the session card and its editor say about a recommended task. */
export function localTaskRecommendationCopy(translate: Translate) {
  return {
    suggestNew: translate('localTasks.recommend.suggestNew', 'Suggested new task'),
    suggestExisting: translate('localTasks.recommend.suggestExisting', 'Suggested: file under'),
    suggestChoose: translate('localTasks.recommend.suggestChoose', 'One of these fits; pick one'),
    newUnder: (title: string): string =>
      translate('localTasks.recommend.newUnder', 'New task · under “{{title}}”', { title }),
    newInProject: (name: string): string =>
      translate('localTasks.recommend.newInProject', 'New task · {{name}}', { name }),
    newWithProject: (name: string): string =>
      translate('localTasks.recommend.newWithProject', 'New task · new project “{{name}}”', {
        name
      }),
    decline: translate('localTasks.recommend.decline', 'Not now'),
    edit: translate('localTasks.recommend.edit', 'Edit'),
    createAndLink: translate('localTasks.recommend.createAndLink', 'Create and link'),
    pickAnother: translate('localTasks.recommend.pickAnother', 'Another…'),
    link: translate('localTasks.recommend.link', 'Link'),
    analyzing: translate('localTasks.recommend.analyzing', 'Sorting out a task…'),
    offline: (host: string): string =>
      translate(
        'localTasks.recommend.offline',
        'The task library is on {{host}}, which is not connected. Confirm once it is back.',
        { host }
      ),
    offlineUnnamed: translate(
      'localTasks.recommend.offlineUnnamed',
      "The task library's host is not connected. Confirm once it is back."
    ),
    suggestion: (change: string): string =>
      translate('localTasks.recommend.suggestion', 'New suggestion: {{change}}', { change }),
    suggestTitle: (title: string): string =>
      translate('localTasks.recommend.suggestTitle', 'rename to “{{title}}”', { title }),
    suggestParent: (title: string): string =>
      translate('localTasks.recommend.suggestParent', 'move under “{{title}}”', { title }),
    suggestTopLevel: translate('localTasks.recommend.suggestTopLevel', 'move to the top level'),
    suggestDescription: translate(
      'localTasks.recommend.suggestDescription',
      'update the description'
    ),
    changeSeparator: translate('localTasks.recommend.changeSeparator', '; '),
    ignore: translate('localTasks.recommend.ignore', 'Ignore'),
    apply: translate('localTasks.recommend.apply', 'Apply'),
    stale: translate(
      'localTasks.recommend.stale',
      'The suggestion changed in the meantime. Check it again.'
    ),
    conflict: (title: string): string =>
      translate('localTasks.recommend.conflict', 'This session is already linked to “{{title}}”.', {
        title
      }),
    conflictUnnamed: translate(
      'localTasks.recommend.conflictUnnamed',
      'This session is already linked to another task.'
    ),
    editorTitle: translate('localTasks.recommend.editorTitle', 'Suggested task'),
    newProjectChip: (name: string): string =>
      translate('localTasks.recommend.newProjectChip', '{{name}} (new)', { name })
  }
}

export type LocalTaskRecommendationCopy = ReturnType<typeof localTaskRecommendationCopy>

/** The task form's title, button and new-project chip for a recommendation; null in other modes. */
export function localTaskRecommendationFormText(mode: LocalTaskFormMode, translate: Translate) {
  if (mode.kind !== 'recommendation') {
    return null
  }
  const copy = localTaskRecommendationCopy(translate)
  const newProject = mode.newTask.newProject
  return {
    title: copy.editorTitle,
    primaryLabel: copy.createAndLink,
    newProjectName: newProject ? copy.newProjectChip(newProject.name) : null
  }
}
