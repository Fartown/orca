import { useEffect } from 'react'
import { toast } from 'sonner'
import type { LocalTaskFailure } from '../../../../../shared/local-tasks/local-task-types'
import type {
  LocalTaskRecommendation,
  LocalTaskSessionRef,
  RecommendationDraft,
  RecommendationEditedField
} from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { normalizeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { openLocalTaskPage } from '@/local-tasks/local-task-navigation'
import { localTaskPageStore } from '@/local-tasks/local-task-page-store'
import { localTasksSync } from '@/local-tasks/local-tasks-sync'
import {
  localTaskEndpointEnvironmentId,
  localTaskEndpointForHost,
  localTaskIdEndpoint,
  type LocalTaskEndpointKey
} from '@/local-tasks/local-task-endpoints'
import { retainLocalTaskLibraryEndpoint } from '@/local-tasks/local-task-library-viewers'
import {
  selectLocalTasksPartition,
  useLocalTasksDomain
} from '@/local-tasks/local-tasks-domain-store'
import { localTaskLibraryWriteReason } from '@/local-tasks/local-task-write-reason'
import { localTaskRecommendationClient } from '@/local-tasks/session-recommendation/local-task-recommendation-client'
import { describeLocalTaskRecommendationWriteFailure } from '@/local-tasks/session-recommendation/local-task-recommendation-failure-copy'
import {
  isLocalTaskLibraryAutoRecommendOn,
  localTaskRecommendationChipShown,
  selectLocalTaskRecommendationForPane,
  selectLocalTaskRecommendationPartition
} from '@/local-tasks/session-recommendation/local-task-recommendation-selectors'
import { useLocalTaskHostLabel } from '../LocalTaskHostLabel'

/** A pane as the chip knows it, with the host its workspace runs on in this client's spelling. */
export type RecommendationPane = {
  hostId: string
  worktreeId: string
  paneKey: string
  sessionId?: string
}

export type SessionRecommendation = {
  endpoint: LocalTaskEndpointKey
  row: LocalTaskRecommendation | null
  /** Whether the header shows the row (`localTaskRecommendationChipShown`). */
  shown: boolean
  /** Why writes to the row's library are blocked now; null while they go through. */
  writeReason: string | null
  /** The library's Orca is out of contact: the row stays as last read, nothing is asked of it. */
  offline: boolean
  libraryLabel: string
  session: LocalTaskSessionRef
}

export function recommendationSessionRef(pane: RecommendationPane): LocalTaskSessionRef {
  return pane.sessionId
    ? {
        hostId: pane.hostId,
        worktreeId: pane.worktreeId,
        surface: 'chat',
        sessionId: pane.sessionId
      }
    : {
        hostId: pane.hostId,
        worktreeId: pane.worktreeId,
        surface: 'terminal',
        paneKey: pane.paneKey
      }
}

/** The pane's recommendation row and whether its library takes writes; null without support. */
export function useSessionRecommendation(pane: RecommendationPane): SessionRecommendation | null {
  const endpoint = localTaskEndpointForHost(pane.hostId)
  const row = useLocalTasksDomain((state) => selectLocalTaskRecommendationForPane(state, pane))
  const supported = useLocalTasksDomain(
    (state) => selectLocalTaskRecommendationPartition(state, pane.hostId) !== null
  )
  const shown = useLocalTasksDomain((state) => {
    const partition = selectLocalTaskRecommendationPartition(state, pane.hostId)
    return Boolean(row && partition && localTaskRecommendationChipShown(row, partition))
  })
  const libraryLabel = useLocalTaskHostLabel(endpoint)
  const offline = useLocalTasksDomain(
    (state) => selectLocalTasksPartition(state, endpoint)?.inContact === false
  )
  const writeReason = useLocalTasksDomain((state) =>
    localTaskLibraryWriteReason(selectLocalTasksPartition(state, endpoint), libraryLabel)
  )
  const autoOn = useLocalTasksDomain((state) => {
    const partition = selectLocalTaskRecommendationPartition(state, pane.hostId)
    return partition !== null && isLocalTaskLibraryAutoRecommendOn(partition)
  })
  const follows = supported && (autoOn || row !== null)
  // Why: a paired library that reported no project gets no change stream; a project made elsewhere
  // would leave this header blind to its rows, so a header on screen keeps the stream open.
  useEffect(() => {
    if (!follows || !endpoint || localTaskEndpointEnvironmentId(endpoint) === null) {
      return
    }
    return retainLocalTaskLibraryEndpoint(endpoint)
  }, [follows, endpoint])
  if (!endpoint || !supported) {
    return null
  }
  return {
    endpoint,
    row,
    shown,
    writeReason,
    offline,
    libraryLabel,
    session: recommendationSessionRef(pane)
  }
}

function reportFailure(failure: LocalTaskFailure, endpoint?: LocalTaskEndpointKey): void {
  toast.error(describeLocalTaskRecommendationWriteFailure(failure))
  // Why: the row changed or went away on the host; re-read so the header shows what it is now.
  if (endpoint && (failure.code === 'stale' || failure.code === 'not_found')) {
    void localTasksSync.refresh(['recommendations'], endpoint)
  }
}

function reportError(error: unknown): void {
  toast.error(
    translate('localTasks.failure.callFailed', 'Could not save the change: {{message}}', {
      message: error instanceof Error ? error.message : String(error)
    })
  )
}

/** Runs one recommendation write; a refusal or a broken call is a toast and resolves to null. */
export async function runRecommendationWrite<T extends { ok: true }>(
  run: () => Promise<T | LocalTaskFailure>,
  endpoint?: LocalTaskEndpointKey
): Promise<T | null> {
  try {
    const result = await run()
    if (result.ok) {
      return result
    }
    reportFailure(result, endpoint)
    return null
  } catch (error) {
    reportError(error)
    return null
  }
}

export function generateSessionRecommendation(
  endpoint: LocalTaskEndpointKey,
  session: LocalTaskSessionRef,
  keep?: { draft: RecommendationDraft; editedFields: RecommendationEditedField[] }
) {
  return runRecommendationWrite(
    () => localTaskRecommendationClient.generate(endpoint, session, keep),
    endpoint
  )
}

export function cancelSessionRecommendation(row: LocalTaskRecommendation) {
  return runRecommendationWrite(
    () => localTaskRecommendationClient.cancel(row),
    localTaskIdEndpoint(row.id)
  )
}

export function dismissSessionRecommendation(row: LocalTaskRecommendation) {
  return runRecommendationWrite(
    () => localTaskRecommendationClient.dismiss(row),
    localTaskIdEndpoint(row.id)
  )
}

export function resolveSessionRecommendationSuggestion(
  row: LocalTaskRecommendation,
  decision: 'apply' | 'ignore'
) {
  return runRecommendationWrite(
    () => localTaskRecommendationClient.resolveSuggestion(row, decision),
    localTaskIdEndpoint(row.id)
  )
}

/** 手动新建任务…: the new-task form, placed in the session's workspace when this window knows it. */
export function openManualTaskForSession(session: LocalTaskSessionRef): void {
  const worktree = useAppStore
    .getState()
    .getKnownWorktreeById(session.worktreeId, normalizeExecutionHostId(session.hostId) ?? undefined)
  openLocalTaskPage({ create: true })
  localTaskPageStore.getState().openCreate(
    worktree
      ? {
          source: {
            worktree,
            paneKey: session.paneKey ?? '',
            agent: '',
            title: '',
            ...(session.sessionId ? { sessionId: session.sessionId } : {})
          }
        }
      : undefined
  )
}

/** Saves what the card changed when it closes; a stale row means it changed elsewhere first. */
export async function saveSessionRecommendationDraft(
  row: Pick<LocalTaskRecommendation, 'id' | 'revision'>,
  draft: RecommendationDraft,
  editedFields: RecommendationEditedField[]
): Promise<void> {
  try {
    const result = await localTaskRecommendationClient.edit(row, draft, editedFields)
    if (!result.ok && result.code !== 'stale') {
      reportFailure(result)
    }
  } catch (error) {
    reportError(error)
  }
}
