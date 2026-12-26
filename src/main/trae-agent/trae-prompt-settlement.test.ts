import { describe, expect, it } from 'vitest'
import { buildAcceptedAgentPromptDelivery } from '../runtime/terminal/input/agent-prompt-submission-verification'

const baseline = {
  generation: 1,
  permissionSequence: 0,
  workingSequence: 3,
  explicitWorkingStartedAt: null,
  explicitRestedAt: null,
  outputSequence: 0,
  status: 'idle' as const
}

function receiptFor(foregroundAgent: 'trae' | 'codex' | null, launchAgent: 'trae' | null) {
  return buildAcceptedAgentPromptDelivery({
    requestId: 'req-1',
    foregroundAgent,
    launchAgent,
    processIncarnation: 'inc-1',
    generation: 1,
    baseline,
    reportsStatus: true,
    submit: { pastedAt: 1, renderWait: 'quiet', enteredAt: 2 }
  })
}

describe('TRAE dispatched prompt settlement', () => {
  it('settles on the turn-start hook like Codex, keeping TRAE as the provider', () => {
    expect(receiptFor('trae', null)).toMatchObject({
      settlementAgent: 'trae',
      inputAccepted: { provider: 'trae', observation: 'supported' }
    })
    expect(receiptFor(null, 'trae').settlementAgent).toBe('trae')
    expect(receiptFor('codex', 'trae').settlementAgent).toBe('codex')
  })
})
