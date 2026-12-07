import type { LocalTaskRecommendation } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'

/**
 * A rule draft named as this window names its session. Why here: the host that owns the row
 * cannot read a terminal tab's name, and the draft's title is the session's until someone
 * changes it or an analysis writes one.
 */
export function nameLocalTaskRuleDraft(
  row: LocalTaskRecommendation | null,
  sessionName: string | null
): LocalTaskRecommendation | null {
  const name = sessionName?.trim().slice(0, 200)
  if (
    !row ||
    !name ||
    row.draftSource !== 'rule' ||
    row.draft?.kind !== 'new' ||
    row.editedFields.includes('title') ||
    row.draft.task.title === name
  ) {
    return row
  }
  return { ...row, draft: { ...row.draft, task: { ...row.draft.task, title: name } } }
}
