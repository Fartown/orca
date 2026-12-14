import { describe, expect, it } from 'vitest'
import type { AutomationEventTrigger } from '../../shared/automation-event-triggers'
import {
  EVENT_ONLY_SCHEDULE,
  THREAD_REPLIES_UNSUPPORTED
} from '../../shared/automation-event-triggers'
import type { HandlerContext } from '../dispatch/dispatch'
import { getBotTargetFlags } from '../automations/automation-bot-create'
import { parseLocalTrigger } from './local-event-trigger-spec'

const LOCAL = parseLocalTrigger(
  'local.tracker.mentioned',
  { provider: 'tracker', kind: 'mentioned' },
  []
)
const SLACK: AutomationEventTrigger = { id: 'on-2', source: 'slack', event: 'mentioned' }

// A host without Orca Cloud: it binds no Slack or GitHub thread.
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: findBot only calls bots.list.
const client = {
  call: async () => ({
    result: { bots: [{ id: 'bot-1', name: 'Helper' }], threadReplies: false }
  })
} as unknown as HandlerContext['client']

async function resultsTo(on: AutomationEventTrigger[], asked?: string) {
  const flags = new Map<string, string | boolean>([['bot', 'Helper']])
  if (asked) {
    flags.set('results-to', asked)
  }
  const made = await getBotTargetFlags(flags, client, on, EVENT_ONLY_SCHEDULE)
  return made?.target.resultsTo
}

describe('local rules answering in their thread from the CLI', () => {
  it('takes and defaults to the thread for local rules only, without Orca Cloud', async () => {
    expect(await resultsTo([LOCAL], 'thread')).toBe('thread')
    expect(await resultsTo([LOCAL])).toBe('thread')
    await expect(resultsTo([SLACK], 'thread')).rejects.toThrow(THREAD_REPLIES_UNSUPPORTED)
    await expect(resultsTo([LOCAL, SLACK], 'thread')).rejects.toThrow(THREAD_REPLIES_UNSUPPORTED)
    expect(await resultsTo([LOCAL, SLACK])).toBe('chat')
  })
})
