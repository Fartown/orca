import { describe, expect, it } from 'vitest'
import {
  judgeLocalTaskChatTurn,
  judgeLocalTaskTerminalTurn,
  type LocalTaskRecommendationHookEvent,
  type LocalTaskTurnLedger
} from './local-task-recommendation-turns'

function stop(
  turnEndedAt: number,
  extra: Partial<LocalTaskRecommendationHookEvent> = {},
  prompt = 'add the export filter'
): LocalTaskRecommendationHookEvent {
  return {
    paneKey: 'tab-1:leaf-1',
    worktreeId: 'repo::/work/shop',
    connectionId: null,
    turnEndedAt,
    turnEndDisposition: 'identified',
    providerSession: { id: 'claude-session-a' },
    ...extra,
    payload: { state: 'done', prompt, agentType: 'claude', ...extra.payload }
  }
}

/** Feeds events the way the monitor does and returns how many turns it counted. */
function countTurns(events: LocalTaskRecommendationHookEvent[]): number {
  const ledgers = new Map<string, LocalTaskTurnLedger>()
  let counted = 0
  for (const event of events) {
    const id = event.providerSession?.id ?? ''
    const judged = judgeLocalTaskTerminalTurn(event, ledgers.get(id))
    if (judged.kind === 'turn') {
      ledgers.set(judged.providerSessionId, judged.ledger)
      counted += judged.counts ? 1 : 0
    }
  }
  return counted
}

describe('judgeLocalTaskTerminalTurn', () => {
  it('counts each turn end once across boundaries, restores, repeats and subagents', () => {
    const counted = countTurns([
      // The session start and a /clear are boundaries, not turns.
      stop(100, { payload: { state: 'done', prompt: '', sessionBoundary: true } }),
      stop(1_000),
      // A repeated Stop and a subagent restating the lead's done keep the stamp.
      stop(1_000),
      stop(1_000, { toolAgentId: 'subagent-1' }),
      // A subagent event never mints a stamp, but must not count even with a new one.
      stop(1_500, { toolAgentId: 'subagent-1' }),
      // Restored rows and replays restate history.
      stop(1_700, { restoredUnconfirmed: true }),
      stop(1_800, { isReplay: true }),
      stop(1_900, { programStatusOnly: true }),
      stop(1_950, { identityOnly: true }),
      stop(1_960, { providerSessionOnly: true }),
      stop(1_970, { structuredHost: 'owned' }),
      stop(1_980, { connectionId: 'ssh-relay-1' }),
      stop(1_990, { turnEndDisposition: 'ambiguous' }),
      stop(1_995, { payload: { state: 'working', prompt: 'x' } }),
      // A slash command ends a turn that is no work.
      stop(2_000, {}, '/goal ship the export'),
      stop(2_500, {}, '  /review  '),
      // An older stamp arriving late is a restatement too.
      stop(900),
      stop(3_000)
    ])
    expect(counted).toBe(2)
  })

  it('counts a blocking Stop hook rerun of the same prompt once', () => {
    expect(
      countTurns([
        stop(1_000, { providerPromptId: 'prompt-1' }),
        stop(1_200, { providerPromptId: 'prompt-1' }),
        stop(2_000, { providerPromptId: 'prompt-2' })
      ])
    ).toBe(2)
  })

  it('starts over when the pane moves to a new agent session after /clear', () => {
    expect(
      countTurns([
        stop(1_000),
        stop(2_000),
        stop(1_500, { providerSession: { id: 'claude-session-b' } }),
        stop(1_600, { providerSession: { id: 'claude-session-b' } })
      ])
    ).toBe(4)
  })

  it('does not take a path or a word that starts with a slash for a command', () => {
    expect(countTurns([stop(1_000, {}, '/Users/me/shop/export.ts fails, look at it')])).toBe(1)
    expect(countTurns([stop(1_000, {}, 'look at /Users/me/shop/export.ts')])).toBe(1)
  })
})

describe('judgeLocalTaskChatTurn', () => {
  it('counts a successful turn once and skips commands, failures and quiet ends', () => {
    const seen = new Set(['turn-1'])
    const turn = { sessionId: 'chat-1', turnId: 'turn-2', outcome: 'success' }
    expect(judgeLocalTaskChatTurn({ ...turn, turnId: 'turn-1' }, seen, 'hi').kind).toBe('repeat')
    expect(judgeLocalTaskChatTurn({ ...turn, outcome: 'failure' }, seen, 'hi').kind).toBe('ignore')
    expect(judgeLocalTaskChatTurn({ ...turn, quiet: true }, seen, 'hi').kind).toBe('ignore')
    expect(judgeLocalTaskChatTurn(turn, seen, '/compact')).toMatchObject({ counts: false })
    expect(judgeLocalTaskChatTurn(turn, seen, 'add the filter')).toMatchObject({ counts: true })
  })
})
