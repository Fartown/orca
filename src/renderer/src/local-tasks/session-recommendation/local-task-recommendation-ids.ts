import {
  localTaskClientHostId,
  localTaskClientSessionIds
} from '../../../../shared/local-tasks/local-task-endpoint-ids'
import type {
  LocalTaskRecommendation,
  LocalTaskSessionRef,
  NewTaskDraft,
  RecommendationDraft,
  RecommendationSuggestion
} from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import {
  SELF_LOCAL_TASK_ENDPOINT,
  localTaskClientId,
  localTaskEndpointAuthority,
  localTaskOwnerId,
  type LocalTaskEndpointKey
} from '../local-task-endpoints'
import { localTaskOwnerSessionTabIds } from '../local-task-client-rows'

type MapId = (id: string) => string

function mapNewDraft(draft: NewTaskDraft, map: MapId): NewTaskDraft {
  return {
    ...draft,
    task: { ...draft.task, ...(draft.task.statusId ? { statusId: map(draft.task.statusId) } : {}) },
    projectId: draft.projectId ? map(draft.projectId) : null,
    parentId: draft.parentId ? map(draft.parentId) : null
  }
}

/** Every library id a draft names, mapped one way or the other; repo ids are Orca's own. */
export function mapLocalTaskRecommendationDraftIds(
  draft: RecommendationDraft,
  map: MapId
): RecommendationDraft {
  switch (draft.kind) {
    case 'new':
      return mapNewDraft(draft, map)
    case 'existing':
      return { ...draft, taskId: map(draft.taskId), fallback: mapNewDraft(draft.fallback, map) }
    case 'choose':
      return {
        ...draft,
        candidateIds: draft.candidateIds.map(map),
        fallback: mapNewDraft(draft.fallback, map)
      }
  }
}

function mapSuggestion(suggestion: RecommendationSuggestion, map: MapId): RecommendationSuggestion {
  return suggestion.parentId
    ? { ...suggestion, parentId: map(suggestion.parentId) }
    : { ...suggestion }
}

/** The session as this client's stores name it: `runtime:{env}` hosts, mirrored terminal panes. */
function toClientSessionRef(
  endpoint: LocalTaskEndpointKey,
  session: LocalTaskSessionRef
): LocalTaskSessionRef {
  const authority = localTaskEndpointAuthority(endpoint)
  const paneKey = session.paneKey
    ? (localTaskClientSessionIds(authority, {
        surface: session.surface,
        tabId: null,
        paneKey: session.paneKey
      }).paneKey ?? session.paneKey)
    : undefined
  return {
    ...session,
    // Why fall back: a leftover non-owned id stays visible and simply never matches a pane.
    hostId: localTaskClientHostId(authority, session.hostId) ?? session.hostId,
    ...(paneKey ? { paneKey } : {})
  }
}

/** A library's row in this client's ids, like `toClientLocalTaskSessionLink` does for links. */
export function toClientLocalTaskRecommendation(
  endpoint: LocalTaskEndpointKey,
  row: LocalTaskRecommendation
): LocalTaskRecommendation {
  if (endpoint === SELF_LOCAL_TASK_ENDPOINT) {
    return row
  }
  const map = (id: string): string => localTaskClientId(endpoint, id)
  return {
    ...row,
    id: map(row.id),
    session: toClientSessionRef(endpoint, row.session),
    draft: row.draft ? mapLocalTaskRecommendationDraftIds(row.draft, map) : null,
    taskId: row.taskId ? map(row.taskId) : null,
    suggestion: row.suggestion ? mapSuggestion(row.suggestion, map) : null
  }
}

/** A draft back in the owning library's ids, for edit, confirm and regeneration. */
export function toOwnerLocalTaskRecommendationDraft(
  draft: RecommendationDraft
): RecommendationDraft {
  return mapLocalTaskRecommendationDraftIds(draft, localTaskOwnerId)
}

/** The pane's terminal tab back in the owner's spelling; the host id is resolved by the caller. */
export function toOwnerLocalTaskSessionRef(
  endpoint: LocalTaskEndpointKey,
  session: LocalTaskSessionRef,
  ownerHostId: string
): LocalTaskSessionRef {
  const paneKey = session.paneKey
    ? localTaskOwnerSessionTabIds(endpoint, {
        surface: session.surface,
        tabId: null,
        paneKey: session.paneKey
      }).paneKey
    : null
  return {
    hostId: ownerHostId,
    worktreeId: session.worktreeId,
    surface: session.surface,
    ...(paneKey ? { paneKey } : {}),
    ...(session.sessionId ? { sessionId: session.sessionId } : {})
  }
}
