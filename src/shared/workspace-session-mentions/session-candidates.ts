import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { isOrcaSessionId } from '../agent-session/identity/orca-session-address'
import { chatPaneKeySessionId } from '../agent-session/view/chat-pane-address'

/** `#` only names a session to the current agent, so any open agent with an Orca session ID qualifies. */
export const SESSION_CANDIDATES_METHOD = 'agent.list'

export type SessionCandidate = {
  title: string
  agent: string
  state: string
  paneKey: string
  sessionId: string
  updatedAt: number
}

export type SessionCandidateSelf = { paneKey?: string; sessionId?: string }

export const sessionCandidateListSchema = lazyZodSchema(() =>
  z.object({
    agents: z.array(
      z.object({
        orcaSessionId: z.string().nullable(),
        agent: z.string().nullable(),
        state: z.string(),
        paneKey: z.string(),
        title: z.string().nullable(),
        updatedAt: z.number()
      })
    )
  })
)

export function sessionCandidates(result: unknown, self: SessionCandidateSelf): SessionCandidate[] {
  return sessionCandidatesOf(sessionCandidateListSchema.parse(result), self)
}

export function sessionCandidatesOf(
  list: z.output<typeof sessionCandidateListSchema>,
  self: SessionCandidateSelf
): SessionCandidate[] {
  const bySession = new Map<string, SessionCandidate>()
  for (const row of list.agents) {
    const sessionId = row.orcaSessionId
    if (
      !sessionId ||
      !isOrcaSessionId(sessionId) ||
      sessionId === self.sessionId ||
      row.paneKey === self.paneKey ||
      (self.sessionId !== undefined && chatPaneKeySessionId(row.paneKey) === self.sessionId)
    ) {
      continue
    }
    const prior = bySession.get(sessionId)
    // A conversation open in two places lists once, at its latest place.
    if (!prior || prior.updatedAt < row.updatedAt) {
      bySession.set(sessionId, {
        title: row.title?.trim() || row.agent || sessionId,
        agent: row.agent ?? '',
        state: row.state,
        paneKey: row.paneKey,
        sessionId,
        updatedAt: row.updatedAt
      })
    }
  }
  return [...bySession.values()]
}
