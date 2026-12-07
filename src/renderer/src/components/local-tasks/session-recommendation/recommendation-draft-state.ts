import type { LocalTaskPriority } from '../../../../../shared/local-tasks/local-task-model'
import type {
  LocalTaskRecommendation,
  NewTaskDraft,
  RecommendationDraft,
  RecommendationEditedField
} from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'

/** The card's own copy of a row: the draft being edited and the fields the user changed. */
export type RecommendationCardState = {
  rowId: string
  revision: number
  draft: RecommendationDraft
  editedFields: RecommendationEditedField[]
  /** Changed since the row was loaded; only then does closing the card save it. */
  dirty: boolean
  /** A `choose` draft's pick: a candidate task, the new task, or nothing yet. */
  choice: { taskId: string } | { newTask: true } | null
  mode: 'view' | 'search'
}

export type RecommendationCardAction =
  | { type: 'load'; row: LocalTaskRecommendation & { draft: RecommendationDraft } }
  | { type: 'title'; value: string }
  | { type: 'description'; value: string }
  | { type: 'project'; projectId: string }
  | { type: 'newProject'; name?: string; prefix?: string }
  | { type: 'parent'; parentId: string | null }
  | { type: 'status'; statusId: string }
  | { type: 'priority'; priority: LocalTaskPriority }
  | { type: 'label'; label: string }
  | { type: 'attach'; taskId: string }
  | { type: 'asNew' }
  | { type: 'choose'; choice: { taskId: string } | { newTask: true } }
  | { type: 'mode'; mode: RecommendationCardState['mode'] }

/** The new task a draft would create: itself, or the fallback behind an existing or choice. */
export function recommendationNewTaskDraft(draft: RecommendationDraft): NewTaskDraft {
  return draft.kind === 'new' ? draft : draft.fallback
}

export function initialRecommendationCardState(
  row: LocalTaskRecommendation & { draft: RecommendationDraft }
): RecommendationCardState {
  return {
    rowId: row.id,
    revision: row.revision,
    draft: row.draft,
    editedFields: row.editedFields,
    dirty: false,
    choice: null,
    mode: 'view'
  }
}

function edited(
  state: RecommendationCardState,
  draft: RecommendationDraft,
  field: RecommendationEditedField
): RecommendationCardState {
  return {
    ...state,
    draft,
    dirty: true,
    editedFields: state.editedFields.includes(field)
      ? state.editedFields
      : [...state.editedFields, field]
  }
}

/** Edits the new task the draft names, wherever it sits in the draft. */
function editNew(
  state: RecommendationCardState,
  field: RecommendationEditedField,
  change: (draft: NewTaskDraft) => NewTaskDraft
): RecommendationCardState {
  const { draft } = state
  const next: RecommendationDraft =
    draft.kind === 'new' ? change(draft) : { ...draft, fallback: change(draft.fallback) }
  return edited(state, next, field)
}

export function recommendationCardReducer(
  state: RecommendationCardState,
  action: RecommendationCardAction
): RecommendationCardState {
  switch (action.type) {
    case 'load':
      return initialRecommendationCardState(action.row)
    case 'title':
      return editNew(state, 'title', (d) => ({ ...d, task: { ...d.task, title: action.value } }))
    case 'description':
      return editNew(state, 'description', (d) => ({
        ...d,
        task: { ...d.task, description: action.value }
      }))
    case 'project':
      // Why reset parent and status: both belong to the old project and the host would refuse them.
      return editNew(state, 'project', (d) => ({
        ...d,
        projectId: action.projectId,
        newProject: undefined,
        parentId: null,
        task: { ...d.task, statusId: undefined }
      }))
    case 'newProject':
      return editNew(state, 'project', (d) =>
        d.newProject
          ? {
              ...d,
              newProject: {
                ...d.newProject,
                name: action.name ?? d.newProject.name,
                prefix: action.prefix ?? d.newProject.prefix
              }
            }
          : d
      )
    case 'parent':
      return editNew(state, 'parent', (d) => ({ ...d, parentId: action.parentId }))
    case 'status':
      return editNew(state, 'status', (d) => ({
        ...d,
        task: { ...d.task, statusId: action.statusId }
      }))
    case 'priority':
      return editNew(state, 'priority', (d) => ({
        ...d,
        task: { ...d.task, priority: action.priority }
      }))
    case 'label':
      return editNew(state, 'labels', (d) => {
        const labels = d.task.labels ?? []
        return {
          ...d,
          task: {
            ...d.task,
            labels: labels.includes(action.label)
              ? labels.filter((label) => label !== action.label)
              : [...labels, action.label]
          }
        }
      })
    case 'attach':
      return {
        ...edited(
          state,
          {
            kind: 'existing',
            taskId: action.taskId,
            reason: '',
            fallback: recommendationNewTaskDraft(state.draft)
          },
          'target'
        ),
        mode: 'view'
      }
    case 'asNew':
      return edited(state, recommendationNewTaskDraft(state.draft), 'target')
    case 'choose':
      return { ...state, choice: action.choice }
    case 'mode':
      return { ...state, mode: action.mode }
  }
}

// Why in memory: a card edited while its library is out of contact keeps its draft until it is back.
const unsaved = new Map<string, RecommendationCardState>()

/** The edits a closed card could not save, while the row is still the one they were made on. */
export function unsavedRecommendationCard(
  row: Pick<LocalTaskRecommendation, 'id' | 'revision'>
): RecommendationCardState | null {
  const held = unsaved.get(row.id)
  return held && held.revision === row.revision ? held : null
}

export function holdUnsavedRecommendationCard(state: RecommendationCardState): void {
  unsaved.set(state.rowId, state)
}

export function dropUnsavedRecommendationCard(rowId: string): void {
  unsaved.delete(rowId)
}
