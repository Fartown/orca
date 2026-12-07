import { useMemo, useState } from 'react'
import { runWhileBusy } from './recommendation-busy-action'
import { localTaskRecommendationShownFailure } from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-failures'
import { FolderPlus, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import type {
  LocalTaskRecommendation,
  RecommendationDraft
} from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { buildLocalTaskIndex, localTaskCategory } from '@/local-tasks/local-task-grouping'
import {
  isTerminalLocalTaskCategory,
  normalizeLocalTaskPrefix
} from '../../../../../shared/local-tasks/local-task-model'
import {
  selectLocalTasksPartition,
  useLocalTasksDomain
} from '@/local-tasks/local-tasks-domain-store'
import { localTaskRecommendationClient } from '@/local-tasks/session-recommendation/local-task-recommendation-client'
import {
  describeLocalTaskRecommendationAnalysisFailure,
  describeLocalTaskRecommendationWriteFailure
} from '@/local-tasks/session-recommendation/local-task-recommendation-failure-copy'
import { RecommendationCandidateList } from './RecommendationCandidateList'
import { RecommendationExistingTask } from './RecommendationExistingTask'
import {
  RecommendationAnalyzing,
  RecommendationBlockedNotice,
  RecommendationCaption,
  RecommendationFailed,
  RecommendationNotice,
  RecommendationReason,
  type RecommendationConflict
} from './RecommendationNotice'
import { RecommendationConflictCard } from './RecommendationConflictCard'
import { RecommendationNewProjectFields } from './RecommendationNewProjectFields'
import { RecommendationTaskDraftForm } from './RecommendationTaskDraftForm'
import { RecommendationTaskSearch } from './RecommendationTaskSearch'
import { recommendationNewTaskDraft } from './recommendation-draft-state'
import { useRecommendationCardDraft } from './use-recommendation-card-draft'
import {
  cancelSessionRecommendation,
  dismissSessionRecommendation,
  generateSessionRecommendation,
  type SessionRecommendation
} from './use-session-recommendation'

type PendingRow = LocalTaskRecommendation & { draft: RecommendationDraft }

const EMPTY: never[] = []

function useLibrary(endpoint: SessionRecommendation['endpoint']) {
  const projects = useLocalTasksDomain(
    (state) => selectLocalTasksPartition(state, endpoint)?.projects ?? EMPTY
  )
  const tasks = useLocalTasksDomain(
    (state) => selectLocalTasksPartition(state, endpoint)?.tasks ?? EMPTY
  )
  const index = useMemo(() => buildLocalTaskIndex(projects, tasks), [projects, tasks])
  return { projects, tasks, index }
}

function captionFor(row: PendingRow, edited: readonly string[]): string {
  if (row.draft.kind === 'choose') {
    return translate('localTasks.recommend.chooseCaption', 'Several tasks fit, pick one')
  }
  if (row.draftSource === 'rule' && edited.length === 0) {
    return translate('localTasks.recommend.ruleCaption', 'New task · titled from this session')
  }
  return edited.length > 0
    ? translate(
        'localTasks.recommend.editedCaption',
        'Suggested new task · your changes are kept when it regenerates'
      )
    : translate('localTasks.recommend.newCaption', 'Suggested new task · from this conversation')
}

function PendingCard({
  recommendation,
  row,
  onConflict,
  onDone,
  onGenerateProjects
}: {
  recommendation: SessionRecommendation
  row: PendingRow
  onConflict: (conflict: RecommendationConflict) => void
  onDone: () => void
  onGenerateProjects?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { endpoint, writeReason, offline, libraryLabel } = recommendation
  const { projects, tasks, index } = useLibrary(endpoint)
  const { state, dispatch, settle } = useRecommendationCardDraft(row, writeReason === null)
  const [busy, setBusy] = useState<'confirm' | 'other' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { draft } = state
  const fallback = recommendationNewTaskDraft(draft)
  const target = draft.kind === 'existing' ? index.tasksById.get(draft.taskId) : undefined
  const candidates =
    draft.kind === 'choose'
      ? draft.candidateIds.flatMap((id) => index.tasksById.get(id) ?? [])
      : EMPTY
  const run = (action: () => Promise<unknown>): Promise<void> =>
    runWhileBusy(setBusy, 'other', null, action)
  const confirm = (): Promise<void> =>
    runWhileBusy(setBusy, 'confirm', null, async () => {
      setError(null)
      try {
        const choice = draft.kind === 'choose' ? (state.choice ?? undefined) : undefined
        const result = await localTaskRecommendationClient.confirm(row, draft, choice)
        if (!result.ok) {
          setError(describeLocalTaskRecommendationWriteFailure(result))
        } else if (result.outcome === 'stale') {
          toast.message(t('localTasks.recommend.updated', 'The suggestion was updated.'))
        } else if (result.outcome === 'conflict') {
          onConflict({ linkedTaskId: result.linkedTaskId })
        } else {
          settle()
          onDone()
        }
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure))
      }
    })
  const primary =
    draft.kind === 'existing'
      ? t('localTasks.recommend.linkThis', 'Link to this task')
      : draft.kind === 'choose' && !(state.choice && 'newTask' in state.choice)
        ? t('localTasks.recommend.link', 'Link')
        : fallback.newProject
          ? t('localTasks.recommend.createProjectAndTask', 'Create project and task, then link')
          : t('localTasks.recommend.createAndLink', 'Create and link')
  if (state.mode === 'search') {
    return (
      <RecommendationTaskSearch
        projects={projects}
        tasks={tasks
          .filter((task) => {
            // Why: confirm refuses a completed or canceled task, so offering one only fails later.
            const category = localTaskCategory(task, index)
            return category !== null && !isTerminalLocalTaskCategory(category)
          })
          .toSorted(
            (a, b) =>
              Number(b.projectId === fallback.projectId) -
                Number(a.projectId === fallback.projectId) || b.updatedAt - a.updatedAt
          )}
        onBack={() => dispatch({ type: 'mode', mode: 'view' })}
        onPick={(taskId) => dispatch({ type: 'attach', taskId })}
      />
    )
  }
  return (
    <div className="flex flex-col gap-3">
      {target ? null : (
        <RecommendationCaption>{captionFor(row, state.editedFields)}</RecommendationCaption>
      )}
      {writeReason ? (
        <RecommendationBlockedNotice
          offline={offline}
          libraryLabel={libraryLabel}
          reason={writeReason}
        />
      ) : null}
      {localTaskRecommendationShownFailure(row) ? (
        <RecommendationNotice icon="error">
          {t(
            'localTasks.recommend.keptDraft',
            'Nothing new came out this time, so the draft is unchanged.'
          )}
        </RecommendationNotice>
      ) : null}
      {draft.kind === 'existing' && target ? (
        <RecommendationExistingTask task={target} index={index} reason={draft.reason} />
      ) : draft.kind === 'choose' ? (
        <>
          <RecommendationCandidateList
            candidates={candidates}
            newTitle={fallback.task.title}
            newParentTitle={
              tasks.find((candidate) => candidate.id === fallback.parentId)?.title ?? null
            }
            choice={state.choice}
            disabled={busy !== null}
            onChoose={(choice) => dispatch({ type: 'choose', choice })}
          />
          {draft.reason ? <RecommendationReason>{draft.reason}</RecommendationReason> : null}
        </>
      ) : (
        <RecommendationTaskDraftForm
          draft={fallback}
          projects={projects}
          tasks={tasks}
          index={index}
          dispatch={dispatch}
          onSearch={() => dispatch({ type: 'mode', mode: 'search' })}
          reason={
            fallback.newProject ? (
              <RecommendationReason>
                {t(
                  'localTasks.recommend.newProjectNotice',
                  'This repository has no task project yet; confirming also creates this one.'
                )}
                <RecommendationNewProjectFields
                  newProject={fallback.newProject}
                  dispatch={dispatch}
                />
                {onGenerateProjects ? (
                  <Button
                    size="xs"
                    variant="outline"
                    className="self-start"
                    onClick={onGenerateProjects}
                  >
                    <FolderPlus />
                    {t(
                      'localTasks.recommend.generateProjects',
                      'Make projects for every repository…'
                    )}
                  </Button>
                ) : null}
              </RecommendationReason>
            ) : fallback.reason ? (
              <RecommendationReason>{fallback.reason}</RecommendationReason>
            ) : null
          }
        />
      )}
      {error ? <RecommendationNotice icon="error">{error}</RecommendationNotice> : null}
      <div className="flex items-center gap-1 border-t border-border/60 pt-3">
        <Button
          size="xs"
          variant="ghost"
          // Why not for an ended session: its host can no longer read the conversation's pane.
          disabled={busy !== null || writeReason !== null || (row.closedAt ?? null) !== null}
          onClick={() =>
            void run(() =>
              generateSessionRecommendation(
                endpoint,
                recommendation.session,
                state.editedFields.length > 0
                  ? { draft, editedFields: state.editedFields }
                  : undefined
              ).then((result) => {
                if (result) {
                  settle()
                }
              })
            )
          }
        >
          <RotateCw />
          {t('localTasks.recommend.regenerate', 'Regenerate')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={busy !== null || writeReason !== null}
          onClick={() =>
            void run(async () => {
              if (await dismissSessionRecommendation(row)) {
                settle()
                onDone()
              }
            })
          }
        >
          {t('localTasks.recommend.dismiss', 'Not this')}
        </Button>
        {draft.kind === 'existing' ? (
          <Button
            size="xs"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => dispatch({ type: 'asNew' })}
          >
            {t('localTasks.recommend.asNew', 'Make it a new task')}
          </Button>
        ) : null}
        <Button
          size="sm"
          className="ml-auto"
          disabled={
            busy !== null ||
            writeReason !== null ||
            (draft.kind === 'choose' && state.choice === null) ||
            fallback.task.title.trim() === '' ||
            (fallback.newProject !== undefined &&
              (fallback.newProject.name.trim() === '' ||
                normalizeLocalTaskPrefix(fallback.newProject.prefix) === null))
          }
          onClick={() => void confirm()}
        >
          {busy === 'confirm' ? <LoadingSpinner className="size-3.5" /> : null}
          {primary}
        </Button>
      </div>
    </div>
  )
}

/** The chip's card: the suggestion to edit and confirm, a regeneration, a failure, or a conflict. */
export function LocalTaskRecommendationCard({
  recommendation,
  row,
  conflict,
  onConflict,
  onDone,
  onManual,
  onGenerateProjects
}: {
  recommendation: SessionRecommendation
  row: LocalTaskRecommendation
  conflict: RecommendationConflict | null
  onConflict: (conflict: RecommendationConflict | null) => void
  onDone: () => void
  onManual: () => void
  onGenerateProjects?: () => void
}): React.JSX.Element | null {
  const [stopping, setStopping] = useState(false)
  const blocked = recommendation.writeReason !== null
  if (conflict) {
    return (
      <RecommendationConflictCard
        recommendation={recommendation}
        conflict={conflict}
        onConflict={onConflict}
        onDone={onDone}
      />
    )
  }
  if (row.state === 'analyzing') {
    return (
      <RecommendationAnalyzing
        disabled={blocked || stopping}
        onStop={() => {
          setStopping(true)
          void cancelSessionRecommendation(row).finally(() => setStopping(false))
        }}
      />
    )
  }
  if (row.state === 'pending' && row.draft) {
    return (
      <PendingCard
        recommendation={recommendation}
        row={{ ...row, draft: row.draft }}
        onConflict={onConflict}
        onDone={onDone}
        onGenerateProjects={onGenerateProjects}
      />
    )
  }
  const failure = localTaskRecommendationShownFailure(row)
  if (!failure) {
    return null
  }
  return (
    <RecommendationFailed
      reason={describeLocalTaskRecommendationAnalysisFailure(failure, recommendation.libraryLabel)}
      disabled={blocked}
      onManual={() => {
        onDone()
        onManual()
      }}
      onRetry={() =>
        void generateSessionRecommendation(recommendation.endpoint, recommendation.session)
      }
    />
  )
}
