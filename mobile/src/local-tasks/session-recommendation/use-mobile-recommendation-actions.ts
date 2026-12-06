import { useState } from 'react'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import type { LocalTask } from '../../../../src/shared/local-tasks/local-task-types'
import type { LocalTaskRecommendation } from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { createLocalTasksApi, type LocalTasksApi } from '../local-tasks-api'
import { localTasksCopy } from '../local-tasks-copy'
import { localTaskWriteMessage } from '../local-task-failure-message'
import { createLocalTaskOperationIds, sendLocalTaskWrite } from '../local-task-operation-ids'
import { localTaskRecommendationCopy } from './local-task-recommendation-copy'
import {
  sendRecommendationConfirm,
  type LocalTaskRecommendationConfirmPayload
} from './mobile-recommendation-actions'

/**
 * The session card's answers to a recommendation, one write at a time. Each kind of answer keeps
 * its operation ids, so pressing again after a lost reply replays the first result.
 */
export function useMobileRecommendationActions(args: {
  client: RpcClient | null
  tasks: readonly LocalTask[]
  onSettled: () => void
}) {
  const t = useMobileTranslation()
  const messages = { copy: localTasksCopy(t), recommend: localTaskRecommendationCopy(t) }
  const [ids] = useState(() => ({
    confirm: createLocalTaskOperationIds(),
    dismiss: createLocalTaskOperationIds(),
    resolve: createLocalTaskOperationIds()
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: (api: LocalTasksApi) => Promise<string | null>): Promise<void> => {
    if (!args.client || busy) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      setError(await work(createLocalTasksApi(args.client)))
    } finally {
      setBusy(false)
      args.onSettled()
    }
  }
  return {
    busy,
    error,
    confirm: (payload: LocalTaskRecommendationConfirmPayload | null) =>
      payload
        ? run(async (api) => {
            const read = await sendRecommendationConfirm(
              api,
              ids.confirm,
              payload,
              messages,
              args.tasks
            )
            return 'message' in read ? read.message : null
          })
        : Promise.resolve(),
    dismiss: (recommendation: LocalTaskRecommendation) =>
      run(async (api) =>
        localTaskWriteMessage(
          messages.copy,
          await sendLocalTaskWrite(
            ids.dismiss,
            { id: recommendation.id, expectedRevision: recommendation.revision },
            api.dismissRecommendation
          )
        )
      ),
    resolve: (recommendation: LocalTaskRecommendation, decision: 'apply' | 'ignore') =>
      run(async (api) =>
        localTaskWriteMessage(
          messages.copy,
          await sendLocalTaskWrite(
            ids.resolve,
            { id: recommendation.id, expectedRevision: recommendation.revision, decision },
            api.resolveRecommendation
          ),
          args.tasks
        )
      )
  }
}
