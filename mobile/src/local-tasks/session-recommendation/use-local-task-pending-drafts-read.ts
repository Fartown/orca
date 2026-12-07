import { useCallback, useEffect, useRef, useState } from 'react'
import type { LocalTaskChangeScope } from '../../../../src/shared/local-tasks/local-task-types'
import type { LocalTaskRecommendation } from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksApi } from '../local-tasks-api'

/** The library's session drafts: those of running sessions, and those whose session ended. */
export type LocalTaskPendingDraftsRead = {
  recommendations: LocalTaskRecommendation[]
  closed: LocalTaskRecommendation[]
  /** Answered at least once for this host. */
  loaded: boolean
  /** Kept apart from the link and attention reads: a failure here is only this list's. */
  error: string | null
}

type Data = LocalTaskPendingDraftsRead & { hostKey: string | null }

function emptyFor(hostKey: string | null): Data {
  return { hostKey, recommendations: [], closed: [], loaded: false, error: null }
}

/**
 * Reads the drafts once the host says it has them, and again on the `recommendations` scope of the
 * change feed. An older host is never asked, and nothing re-reads on a timer or after a failure.
 */
export function useLocalTaskPendingDraftsRead(
  api: LocalTasksApi | null,
  hostKey: string | null,
  supported: boolean
): LocalTaskPendingDraftsRead & { reload: (scopes?: readonly LocalTaskChangeScope[]) => void } {
  const [data, setData] = useState<Data>(() => emptyFor(hostKey))
  const sequence = useRef(0)
  const reload = useCallback(
    (scopes?: readonly LocalTaskChangeScope[]) => {
      if (!api || !supported || (scopes && !scopes.includes('recommendations'))) {
        return
      }
      const turn = ++sequence.current
      api.recommendations().then(
        (reply) => {
          if (turn === sequence.current) {
            setData({
              hostKey,
              recommendations: reply.recommendations,
              closed: reply.closed ?? [],
              loaded: true,
              error: null
            })
          }
        },
        (error: unknown) => {
          if (turn === sequence.current) {
            const message = error instanceof Error ? error.message : String(error)
            setData((previous) => ({
              ...(previous.hostKey === hostKey ? previous : emptyFor(hostKey)),
              error: message
            }))
          }
        }
      )
    },
    [api, hostKey, supported]
  )
  // The status that says the host has drafts arrives after the page's first read.
  useEffect(() => {
    reload()
  }, [reload])
  const current = data.hostKey === hostKey && supported ? data : emptyFor(hostKey)
  return {
    recommendations: current.recommendations,
    closed: current.closed,
    loaded: current.loaded,
    error: current.error,
    reload
  }
}
