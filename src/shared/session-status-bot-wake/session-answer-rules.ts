// A question the bot was told about is answered when its session goes back to work, wherever the
// answer was typed. Pure; the controller records what was told and hears every pane change.
import type { ObservedPaneChange } from './session-stop-notice-rules'
import type { SessionStopNotice } from './session-stop-notice-text'

/** Per pane, the waiting stay last told to the bot and not yet answered or moved past. */
export type ToldQuestions = ReadonlyMap<string, SessionStopNotice>

export const TOLD_QUESTIONS_MAX = 500

/** Recorded as the message is sent, so an answer typed while the send settles is not missed; a
 *  notice dropped in quiet hours is never sent and never told. */
export function rememberToldQuestions(
  told: ToldQuestions,
  sending: readonly SessionStopNotice[]
): ToldQuestions {
  const next = new Map(told)
  for (const notice of sending) {
    if (notice.kind === 'needs-input') {
      next.delete(notice.paneKey)
      next.set(notice.paneKey, notice)
    }
  }
  while (next.size > TOLD_QUESTIONS_MAX) {
    const oldest = next.keys().next().value
    if (oldest === undefined) {
      break
    }
    next.delete(oldest)
  }
  return next
}

/** A send that failed told nothing; a stay told since, or already answered, is left as it is. */
export function forgetUntoldQuestions(
  told: ToldQuestions,
  undelivered: readonly SessionStopNotice[]
): ToldQuestions {
  const next = new Map(told)
  for (const notice of undelivered) {
    if (next.get(notice.paneKey) === notice) {
      next.delete(notice.paneKey)
    }
  }
  return next
}

/** Any move ends the told stay; only a move back to work answers it (a new question, a finish or
 *  a closed pane does not, and leaves the bot's question to the session's own next notice). */
export function answerOfPaneChange(
  told: ToldQuestions,
  change: ObservedPaneChange
): { told: ToldQuestions; answered: SessionStopNotice | null } {
  const question = change.kind === 'moved' ? told.get(change.paneKey) : undefined
  if (!question || change.kind !== 'moved') {
    return { told, answered: null }
  }
  const next = new Map(told)
  next.delete(change.paneKey)
  return { told: next, answered: change.to === 'working' ? question : null }
}
