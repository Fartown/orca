import { describe, expect, it } from 'vitest'
import { NO_TRANSCRIPT_MESSAGES } from '../ai-vault/transcripts/session-transcript-consumers'
import { createTraeSessionResumeState } from './trae-session-history-parser'

const SESSION_ID = '01a263c9-6053-7e83-9f64-c6c4c4237d32'
const FILE = {
  path: `/home/dev/.trae/cli/sessions/2026/12/11/rollout-2026-12-11T14-27-55-${SESSION_ID}.jsonl`,
  mtimeMs: 1,
  modifiedAt: '2026-12-11T14:27:55.000Z'
}

function line(timestamp: string, type: string, payload: object): string {
  return JSON.stringify({ timestamp, type, payload })
}

function userMessage(timestamp: string, text: string): string {
  return line(timestamp, 'response_item', {
    type: 'message',
    role: 'user',
    content: [{ type: 'input_text', text }]
  })
}

describe('TRAE session history incremental fold', () => {
  it('stays a TRAE row with a TRAE resume command after resuming on appended lines', async () => {
    const first = createTraeSessionResumeState(FILE, NO_TRANSCRIPT_MESSAGES)
    first.consumeLine(
      line('2026-12-11T14:27:55.000Z', 'session_meta', { id: SESSION_ID, cwd: '/srv/work' })
    )
    first.consumeLine(userMessage('2026-12-11T14:28:00.000Z', 'first prompt'))
    expect(first.snapshot).toBeUndefined()

    const resumed = first.clone()
    resumed.consumeLine(userMessage('2026-12-11T14:30:00.000Z', 'second prompt'))
    const session = await resumed.finalize('linux')

    expect(session).toMatchObject({ agent: 'trae', sessionId: SESSION_ID, codexHome: null })
    expect(session?.id).toContain(':trae:')
    expect(session?.resumeCommand).toContain('traecli')
    expect(resumed.clone().snapshot).toBeUndefined()
  })
})
