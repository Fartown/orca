import { useState } from 'react'
import { Plus, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { openLocalTaskPage } from '@/local-tasks/local-task-navigation'
import {
  localTaskPageStore,
  type LocalTaskCreateDefaults
} from '@/local-tasks/local-task-page-store'
import {
  generateSessionRecommendation,
  useSessionRecommendation,
  type RecommendationPane
} from './session-recommendation/use-session-recommendation'

type CreateSource = NonNullable<LocalTaskCreateDefaults['source']>

/** 记成任务…: the new-task form, titled from the session and placed in its workspace. */
function RecordButton({ source }: { source: CreateSource }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button
      variant="ghost"
      size="xs"
      tabIndex={-1}
      className="h-5"
      onClick={() => {
        openLocalTaskPage({ create: true })
        localTaskPageStore.getState().openCreate({ source })
      }}
    >
      <Plus className="size-3" />
      <span className="text-2xs">{t('localTasks.sidebar.record', 'Make task…')}</span>
    </Button>
  )
}

/**
 * 生成任务: asks the library's Orca to work out a task for this session; the suggestion shows in
 * the session's header. Hidden where the library offers no recommendations or one is waiting.
 */
function GenerateButton({ pane }: { pane: RecommendationPane }): React.JSX.Element | null {
  const t = useTranslate()
  const recommendation = useSessionRecommendation(pane)
  const [asking, setAsking] = useState(false)
  const state = recommendation?.row?.state
  if (!recommendation || state === 'pending' || state === 'linked') {
    return null
  }
  const analyzing = asking || state === 'analyzing'
  if (analyzing) {
    // Why icon only: the row's title must stay readable; the session header spells out the state.
    return (
      <span
        role="status"
        aria-label={t('localTasks.recommend.chip.analyzing', 'Working out a task…')}
        className="flex size-5 items-center justify-center text-muted-foreground"
      >
        <LoadingSpinner className="size-3" />
      </span>
    )
  }
  return (
    <Button
      variant="ghost"
      size="xs"
      tabIndex={-1}
      className="h-5"
      disabled={recommendation.writeReason !== null}
      onClick={() => {
        setAsking(true)
        void generateSessionRecommendation(recommendation.endpoint, recommendation.session).finally(
          () => setAsking(false)
        )
      }}
    >
      <Sparkles className="size-3" />
      <span className="text-2xs">{t('localTasks.recommend.chip.entry', 'Make a task')}</span>
    </Button>
  )
}

/** The trailing actions of an unlinked session row in the sidebar. */
export function LocalTaskUnlinkedSessionActions({
  pane,
  source
}: {
  pane: RecommendationPane
  source: CreateSource
}): React.JSX.Element {
  return (
    <span className="flex items-center">
      <GenerateButton pane={pane} />
      <RecordButton source={source} />
    </span>
  )
}
