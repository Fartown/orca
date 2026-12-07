import type { TurnEndDisposition } from '../../agent-status/contracts/agent-status-types'

// Why the whole prompt: status rows fold the prompt to one line, so "one line" proves nothing.
const SLASH_COMMAND = /^\/[\w:.-]+(?:\s[\s\S]*)?$/

/** A prompt that is one slash command (`/review`, `/goal ship it`), which is no turn of work. */
export function isLocalTaskSlashCommandPrompt(prompt: string | null | undefined): boolean {
  return SLASH_COMMAND.test((prompt ?? '').trim())
}

// Why: agents put their own context (Codex's environment, Claude's command echoes) in user turns.
const INJECTED_USER_TEXT = /^<[\w-]+>[\s\S]*<\/[\w-]+>$/

/** A transcript user message a person wrote: not empty, not a command, not agent-injected. */
export function isLocalTaskHumanPrompt(text: string): boolean {
  const trimmed = text.trim()
  return (
    trimmed.length > 0 &&
    !INJECTED_USER_TEXT.test(trimmed) &&
    !isLocalTaskSlashCommandPrompt(trimmed)
  )
}

/** The hook status fields a turn judgment reads; the host's enriched status events carry them. */
export type LocalTaskRecommendationHookEvent = {
  paneKey: string
  worktreeId?: string
  connectionId: string | null
  isReplay?: boolean
  restoredUnconfirmed?: true
  structuredHost?: string
  providerSessionOnly?: boolean
  programStatusOnly?: true
  identityOnly?: true
  toolAgentId?: string
  providerPromptId?: string
  turnEndedAt?: number
  turnEndDisposition?: TurnEndDisposition
  providerSession?: { id: string; transcriptPath?: string; cwd?: string }
  observation?: { origin: string }
  payload: {
    state: string
    prompt: string
    sessionBoundary?: boolean
    agentType?: string
    lastAssistantMessage?: string
  }
}

/** The last turn end already accounted for in one agent session. */
export type LocalTaskTurnLedger = { turnEndedAt: number; promptId?: string }

export type LocalTaskTurnJudgment =
  /** Not a live end of the lead agent's own turn on this host. */
  | { kind: 'ignore' }
  /** A turn end already accounted for: a repeated Stop, a replay, a restatement. */
  | { kind: 'repeat' }
  /** A new turn end; `counts` is false for a slash command or a second end of one prompt. */
  | { kind: 'turn'; providerSessionId: string; ledger: LocalTaskTurnLedger; counts: boolean }

const IGNORE: LocalTaskTurnJudgment = { kind: 'ignore' }
const REPEAT: LocalTaskTurnJudgment = { kind: 'repeat' }

/**
 * Whether a terminal hook event ends a new turn of its agent session. The host stamps each turn's
 * end once (`turnEndedAt`, `identified`); repeated Stops, replays and a subagent's restated
 * `done` reuse that stamp, so comparing it with the ledger counts every turn once.
 */
export function judgeLocalTaskTerminalTurn(
  event: LocalTaskRecommendationHookEvent,
  ledger: LocalTaskTurnLedger | undefined
): LocalTaskTurnJudgment {
  const providerSessionId = event.providerSession?.id
  if (
    // Why connection: only this host's own hooks mint turn ends; relayed rows restate them.
    event.connectionId !== null ||
    event.isReplay === true ||
    event.restoredUnconfirmed === true ||
    event.structuredHost !== undefined ||
    event.providerSessionOnly === true ||
    event.programStatusOnly === true ||
    event.identityOnly === true ||
    event.toolAgentId !== undefined ||
    event.payload.state !== 'done' ||
    event.payload.sessionBoundary === true ||
    event.turnEndDisposition !== 'identified' ||
    event.turnEndedAt === undefined ||
    !providerSessionId
  ) {
    return IGNORE
  }
  if (ledger && event.turnEndedAt <= ledger.turnEndedAt) {
    return REPEAT
  }
  const promptId = event.providerPromptId
  // Why: a blocking Stop hook sends Claude back to work, ending the same prompt twice.
  const samePrompt = promptId !== undefined && promptId === ledger?.promptId
  return {
    kind: 'turn',
    providerSessionId,
    ledger: { turnEndedAt: event.turnEndedAt, ...(promptId ? { promptId } : {}) },
    counts: !samePrompt && !isLocalTaskSlashCommandPrompt(event.payload.prompt)
  }
}

/** The completion fields a chat turn judgment reads. */
export type LocalTaskRecommendationChatTurn = {
  sessionId: string
  turnId: string
  outcome: string
  quiet?: true
}

/**
 * Whether a structured chat's turn completion is a new counted turn. `seen` holds the turn ids
 * already judged for the session; `prompt` is the turn's own text, when the host can read it.
 */
export function judgeLocalTaskChatTurn(
  completion: LocalTaskRecommendationChatTurn,
  seen: ReadonlySet<string> | undefined,
  prompt: string | null
): LocalTaskTurnJudgment {
  if (completion.outcome !== 'success' || completion.quiet === true) {
    return IGNORE
  }
  if (seen?.has(completion.turnId)) {
    return REPEAT
  }
  return {
    kind: 'turn',
    providerSessionId: completion.sessionId,
    ledger: { turnEndedAt: 0, promptId: completion.turnId },
    counts: !isLocalTaskSlashCommandPrompt(prompt)
  }
}
