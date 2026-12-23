import { describe, expect, it } from 'vitest'
import {
  agentForksConversations,
  getAgentForkArgv,
  getAgentResumeArgv
} from '../../shared/agent-launch/startup/agent-resume-argv'
import { extractAgentProviderSession } from '../../shared/agent-session/lifecycle/agent-session-resume'

// Shape of a TRAE CLI 0.221.0 SessionStart hook payload (ids and paths anonymised).
const SESSION_START = {
  session_id: '01a263c9-6053-7e83-9f64-c6c4c4237d32',
  transcript_path:
    '/home/dev/.trae/cli/sessions/2026/12/11/rollout-2026-12-11T14-27-55-01a263c9-6053-7e83-9f64-c6c4c4237d32.jsonl',
  cwd: '/srv/work',
  hook_event_name: 'SessionStart',
  model: 'model-x',
  source: 'startup'
}

describe('TRAE CLI resume and fork', () => {
  it('resumes and forks the session its hooks reported', () => {
    const session = extractAgentProviderSession('trae', SESSION_START)
    expect(session).toEqual({
      key: 'session_id',
      id: '01a263c9-6053-7e83-9f64-c6c4c4237d32',
      transcriptPath:
        '/home/dev/.trae/cli/sessions/2026/12/11/rollout-2026-12-11T14-27-55-01a263c9-6053-7e83-9f64-c6c4c4237d32.jsonl'
    })
    expect(getAgentResumeArgv('trae', session!)).toEqual([
      'traecli',
      'resume',
      '01a263c9-6053-7e83-9f64-c6c4c4237d32'
    ])
    expect(getAgentForkArgv('trae', session!)).toEqual([
      'traecli',
      'fork',
      '01a263c9-6053-7e83-9f64-c6c4c4237d32'
    ])
    expect(agentForksConversations('trae')).toBe(true)
  })

  it('never turns an option-looking or foreign-keyed id into argv', () => {
    expect(extractAgentProviderSession('trae', { ...SESSION_START, session_id: '--yolo' })).toBe(
      null
    )
    const conversation = { key: 'conversation_id' as const, id: 'abc' }
    expect(getAgentResumeArgv('trae', conversation)).toBe(null)
    expect(getAgentForkArgv('trae', conversation)).toBe(null)
  })
})
