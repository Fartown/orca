import { useEffect, useReducer, useRef } from 'react'
import type {
  LocalTaskRecommendation,
  RecommendationDraft
} from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import {
  dropUnsavedRecommendationCard,
  holdUnsavedRecommendationCard,
  initialRecommendationCardState,
  recommendationCardReducer,
  unsavedRecommendationCard,
  type RecommendationCardAction,
  type RecommendationCardState
} from './recommendation-draft-state'
import { saveSessionRecommendationDraft } from './use-session-recommendation'

type PendingRow = LocalTaskRecommendation & { draft: RecommendationDraft }

/**
 * The card's editing state for a pending row. A newer row replaces it while nothing was changed;
 * closing the card saves the changes, or holds them while the library can't take writes.
 */
export function useRecommendationCardDraft(
  row: PendingRow,
  writable: boolean
): {
  state: RecommendationCardState
  dispatch: (action: RecommendationCardAction) => void
  /** Called once the draft went out with a confirm, so closing does not save it again. */
  settle: () => void
} {
  const [state, dispatch] = useReducer(
    recommendationCardReducer,
    row,
    (initial) => unsavedRecommendationCard(initial) ?? initialRecommendationCardState(initial)
  )
  const latest = useRef({ state, row, writable, settled: false })
  useEffect(() => {
    latest.current = { ...latest.current, state, row, writable }
  })

  useEffect(() => {
    if (row.id !== state.rowId || (row.revision !== state.revision && !state.dirty)) {
      dispatch({ type: 'load', row })
    }
  }, [row, state.rowId, state.revision, state.dirty])

  useEffect(
    () => () => {
      const { state: last, row: shown, writable: canWrite, settled } = latest.current
      if (settled || !last.dirty || last.rowId !== shown.id) {
        return
      }
      if (!canWrite) {
        holdUnsavedRecommendationCard(last)
        return
      }
      dropUnsavedRecommendationCard(last.rowId)
      // Why the edit's own revision: a change made elsewhere meanwhile wins over this one.
      void saveSessionRecommendationDraft(
        { id: last.rowId, revision: last.revision },
        last.draft,
        last.editedFields
      )
    },
    []
  )

  return {
    state,
    dispatch,
    settle: () => {
      latest.current.settled = true
      dropUnsavedRecommendationCard(row.id)
    }
  }
}
