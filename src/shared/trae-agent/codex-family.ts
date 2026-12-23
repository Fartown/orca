// TRAE CLI is a Codex fork: its hooks, rollouts and turn lifecycle are Codex's, so status logic treats both alike.
export type CodexFamilyAgent = 'codex' | 'trae'

export function isCodexFamilyAgent(agent: string | null | undefined): agent is CodexFamilyAgent {
  return agent === 'codex' || agent === 'trae'
}

/** A SessionStart carrying no typed prompt opens no turn. */
export function isPromptlessCodexFamilyStart(event: {
  source?: string
  hookEventName?: string
  hasExplicitPrompt?: boolean
}): boolean {
  return (
    isCodexFamilyAgent(event.source) &&
    event.hookEventName === 'SessionStart' &&
    !event.hasExplicitPrompt
  )
}

export function isWorkingCodexFamilyRow(row: { agentType?: string; state: string }): boolean {
  return isCodexFamilyAgent(row.agentType) && row.state === 'working'
}

/** Continuity across rows needs the same agent: a Codex row never carries a TRAE session's turn, nor the reverse. */
export function sameCodexFamilyAgent(
  previous: string | null | undefined,
  incoming: string | null | undefined
): boolean {
  return isCodexFamilyAgent(previous) && previous === incoming
}

/** The hook source for a row the shared Codex provider restates; rows from other agents stay Codex's. */
export function codexFamilySource(agent: string | null | undefined): CodexFamilyAgent {
  return isCodexFamilyAgent(agent) ? agent : 'codex'
}

/** The shared Codex provider labels what it builds `codex`; a TRAE pane's restated rows keep TRAE's label. */
export function withCodexFamilyAgent<T extends { agentType?: string }>(
  payload: T,
  agent: string | null | undefined
): T {
  return isCodexFamilyAgent(agent) && payload.agentType !== agent
    ? { ...payload, agentType: agent }
    : payload
}
