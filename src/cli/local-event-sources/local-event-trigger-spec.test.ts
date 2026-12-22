import { describe, expect, it } from 'vitest'
import { AutomationEventTriggers } from '../../shared/rpc-contract/automation-bot-params'
import { parseLocalTrigger } from './local-event-trigger-spec'

describe('local event rule specs', () => {
  it('carries a rule the CLI parses through the host contract unchanged', () => {
    const rule = parseLocalTrigger(
      'local.tracker.mentioned in=repo-7',
      { provider: 'tracker', kind: 'mentioned' },
      [['in', 'repo-7']]
    )
    const named = { ...rule, names: { 'repo-7': 'Repo 7' } }
    expect(AutomationEventTriggers.parse([named])).toEqual([named])
    expect(() => AutomationEventTriggers.parse([{ ...rule, provider: 'Bad Name' }])).toThrow()
  })
})
