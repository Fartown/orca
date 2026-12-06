import { useMemo } from 'react'
import { Modal } from 'react-native'
import { useBackClaim } from '../../navigation/use-back-claim'
import { useWorkspaceExecutionHost } from '../../navigation/workspace-execution-host'
import { localTaskEndpointFor } from '../local-task-endpoint'
import type { LocalTaskFormMode } from '../local-task-form-state'
import { LocalTaskFormView } from '../local-task-form-view'
import type { RecommendationEditRequest } from '../LocalTaskSessionCard'
import { useLocalTaskSessionStrip } from '../use-local-task-session-strip'
import { useLocalTasksLibrary } from '../use-local-tasks-library'
import { localTaskRecommendationNewTask } from './local-task-recommendation-draft'

/**
 * The task form over the session for a pending recommendation's "Edit", filled in with what the
 * host suggested; saving confirms it there. It confirms against the version the user opened, so a
 * change made elsewhere meanwhile comes back as stale instead of being overwritten. The library's
 * projects and tasks it picks from are read only while it is open and in contact.
 */
export function LocalTaskRecommendationEditor({
  request,
  onClose
}: {
  request: RecommendationEditRequest | null
  onClose: () => void
}) {
  const executionHost = useWorkspaceExecutionHost()
  const endpoint = useMemo(() => localTaskEndpointFor(executionHost), [executionHost])
  const strip = useLocalTaskSessionStrip(request?.hostId, endpoint, {
    worktreeId: request?.worktreeId ?? '',
    activeSessionTab: null
  })
  const library = useLocalTasksLibrary(
    request ? strip.client : null,
    request !== null && strip.live,
    request ? `${request.hostId}|${endpoint.key}` : null
  )
  useBackClaim(
    request
      ? () => {
          onClose()
          return true
        }
      : null
  )
  const mode = useMemo((): LocalTaskFormMode | null => {
    const draft = request?.recommendation.draft
    return request && draft
      ? {
          kind: 'recommendation',
          recommendation: request.recommendation,
          newTask: localTaskRecommendationNewTask(draft)
        }
      : null
  }, [request])
  if (!mode || !library.api) {
    return null
  }
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <LocalTaskFormView
        library={library}
        api={library.api}
        mode={mode}
        readOnly={!strip.live}
        onClose={onClose}
        onDone={() => {
          strip.reload()
          onClose()
        }}
      />
    </Modal>
  )
}
