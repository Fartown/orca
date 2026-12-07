import { useState } from 'react'
import { matchesLocalTaskQuery } from '../../../../src/shared/local-tasks/local-task-grouping'
import type { LocalTaskRecommendation } from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { BottomDrawer } from '../../components/bottom-drawer/BottomDrawer'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { LocalTaskChoiceSheet } from '../local-task-choice-sheet'
import { localTasksCopy } from '../local-tasks-copy'
import type { LocalTasksLibrary } from '../use-local-tasks-library'
import type { LocalTaskPendingDraftSite } from './local-task-pending-draft-row'
import { LocalTaskRecommendationSection } from './local-task-recommendation-card'
import { localTaskRecommendationChoices } from './local-task-recommendation-view'
import { confirmForTask } from './mobile-recommendation-actions'
import { useMobileRecommendationActions } from './use-mobile-recommendation-actions'

/**
 * "Review and confirm" for one draft away from its session: the card the session screen shows, with
 * "Edit" handed to the page's task form and "Another…" picked from the library's unfinished tasks.
 * Keyed by draft, so a pick or an error never carries over to the next one opened.
 */
export function LocalTaskPendingDraftReviewDrawer(props: {
  visible: boolean
  row: LocalTaskRecommendation
  site: LocalTaskPendingDraftSite
  library: LocalTasksLibrary
  canWrite: boolean
  onEdit: () => void
  onClose: () => void
}) {
  const t = useMobileTranslation()
  const copy = localTasksCopy(t)
  const { row, site, library } = props
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState('')
  const reload = () => library.reload(['recommendations', 'tasks', 'links'])
  const actions = useMobileRecommendationActions({
    client: site.client,
    tasks: library.tasks,
    onSettled: reload
  })
  const data = {
    links: library.work.links,
    tasks: library.tasks,
    progress: library.work.progress,
    projects: library.projects
  }
  const choices = picking ? localTaskRecommendationChoices(data, row) : []
  return (
    <>
      <BottomDrawer visible={props.visible && !picking} onClose={props.onClose} contentScrollable>
        <LocalTaskRecommendationSection
          recommendation={row}
          library={{ client: site.client, data, live: props.canWrite, reload }}
          pairedHostId={site.hostId}
          serverName={site.endpoint.executionHost ? site.label : null}
          onEdit={props.onEdit}
          onPickAnother={() => setPicking(true)}
        />
      </BottomDrawer>
      <LocalTaskChoiceSheet
        visible={props.visible && picking}
        title={copy.work.linkSessionTitle}
        error={actions.error}
        loading={actions.busy}
        search={
          choices.length > 1
            ? { query, placeholder: copy.searchPlaceholder, onChange: setQuery }
            : null
        }
        choices={choices
          .filter((task) => matchesLocalTaskQuery(task, undefined, query))
          .map((task) => ({
            key: task.id,
            label: task.title,
            subtitle: task.ref,
            disabled: !props.canWrite || actions.busy,
            onPress: () => void actions.confirm(confirmForTask(row, task.id))
          }))}
        onClose={() => setPicking(false)}
      />
    </>
  )
}
