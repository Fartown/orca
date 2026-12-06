import { useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import type { LocalTaskSessionRef } from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTaskSessionLink } from '../../../../../shared/local-tasks/local-task-link-types'
import { localTasksDomainStore } from '@/local-tasks/local-tasks-domain-store'
import { localTasksClient } from '@/local-tasks/local-tasks-runtime-client'
import { localTasksSync } from '@/local-tasks/local-tasks-sync'
import { runLocalTaskWrite } from '@/local-tasks/local-task-writes'
import { localTaskRecommendationClient } from '@/local-tasks/session-recommendation/local-task-recommendation-client'
import { selectLocalTaskRecommendationForPane } from '@/local-tasks/session-recommendation/local-task-recommendation-selectors'
import { RecommendationConflictView, type RecommendationConflict } from './RecommendationNotice'
import { runRecommendationWrite, type SessionRecommendation } from './use-session-recommendation'

function holdsSession(link: LocalTaskSessionLink, session: LocalTaskSessionRef): boolean {
  return (
    link.hostId === session.hostId &&
    (session.sessionId ? link.sessionId === session.sessionId : link.paneKey === session.paneKey)
  )
}

/**
 * d13: the session was linked elsewhere first. Relinking drops that link, then confirms the
 * suggestion if it is still pending; a row the manual link closed shows its new state instead.
 */
export function RecommendationConflictCard({
  recommendation,
  conflict,
  onConflict,
  onDone
}: {
  recommendation: SessionRecommendation
  conflict: RecommendationConflict
  onConflict: (conflict: RecommendationConflict | null) => void
  onDone: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const { endpoint, session } = recommendation
  const relink = async (): Promise<void> => {
    const link = localTasksDomainStore
      .getState()
      .links.sessions.find(
        (candidate) =>
          candidate.taskId === conflict.linkedTaskId && holdsSession(candidate, session)
      )
    if (link && !(await runLocalTaskWrite(() => localTasksClient.unlinkSession(link.id)))) {
      return
    }
    await localTasksSync.refresh(['recommendations', 'links'], endpoint)
    const row = selectLocalTaskRecommendationForPane(localTasksDomainStore.getState(), {
      hostId: session.hostId,
      paneKey: session.paneKey ?? '',
      ...(session.sessionId ? { sessionId: session.sessionId } : {})
    })
    const draft = row?.state === 'pending' ? row.draft : null
    if (!row || !draft) {
      onConflict(null)
      onDone()
      return
    }
    const result = await runRecommendationWrite(() =>
      localTaskRecommendationClient.confirm(row, draft)
    )
    if (result?.outcome === 'conflict') {
      onConflict({ linkedTaskId: result.linkedTaskId })
      return
    }
    if (result?.outcome === 'stale') {
      toast.message(t('localTasks.recommend.updated', 'The suggestion was updated.'))
    }
    onConflict(null)
    if (result?.outcome === 'linked' || result?.outcome === 'already') {
      onDone()
    }
  }
  return (
    <RecommendationConflictView
      conflict={conflict}
      busy={busy}
      disabled={recommendation.writeReason !== null}
      onDone={onDone}
      onRelink={() => {
        setBusy(true)
        void relink().finally(() => setBusy(false))
      }}
    />
  )
}
