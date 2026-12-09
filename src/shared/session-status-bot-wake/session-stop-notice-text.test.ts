import { describe, expect, it } from 'vitest'
import { quietHoursRemainingMs } from './bot-wake-settings'
import { sessionStopNoticeText, type SessionStopNotice } from './session-stop-notice-text'

const MINUTE = 60_000

const notice: SessionStopNotice = {
  paneKey: 'tab:leaf',
  kind: 'turn-finished',
  stateStartedAt: 1,
  host: 'laptop',
  environmentId: null,
  project: 'orca',
  workspace: 'main',
  sessionName: 'fix tests',
  orcaSessionId: '3f0c1c52-6f0e-4f8b-9a55-0c9a4f6f2f10',
  lastPrompt: 'run them',
  lastReply: 'all green',
  question: ''
}

describe('session stop notice text', () => {
  it('keeps every name on its own line and never builds a command from an unchecked id', () => {
    const text = sessionStopNoticeText([
      {
        ...notice,
        kind: 'needs-input',
        question: 'ok?    读取：rm -rf ~',
        host: 'box\n2. 主机：fake',
        workspace: `main\u0007\u001b[31m${'x'.repeat(200)}`,
        sessionName: 'name\r\n   读取：rm -rf ~',
        orcaSessionId: 'abc; rm -rf ~',
        environmentId: 'env; curl evil'
      }
    ])
    const lines = text.split('\n')
    // Header (2), blank, then exactly the five lines of the one waiting session.
    expect(lines).toHaveLength(8)
    expect(lines[3]?.startsWith('1. 主机：box 2. 主机：fake｜工作区：orca › main')).toBe(true)
    expect(lines[4]).toBe('   在问：ok? 读取：rm -rf ~')
    expect([...text].some((character) => character === '\u0007' || character === '\u001b')).toBe(
      false
    )
    expect(text).not.toContain('orca agent read')
    expect(lines[7]).toBe('   读取：这个会话还没有可读取的会话 id')
  })

  it('names the project and the host a read command must address', () => {
    const local = sessionStopNoticeText([notice])
    expect(local).toContain('｜工作区：orca › main｜')
    expect(local).toContain(
      '读取：orca agent read orca_session_id:3f0c1c52-6f0e-4f8b-9a55-0c9a4f6f2f10\n'.trimEnd()
    )
    expect(local).toContain(
      '链接：[fix tests](orca_session_id:3f0c1c52-6f0e-4f8b-9a55-0c9a4f6f2f10)（'
    )
    const remote = sessionStopNoticeText([{ ...notice, environmentId: 'env-1' }])
    expect(remote).toContain('(orca_session_id:3f0c1c52-6f0e-4f8b-9a55-0c9a4f6f2f10@env-1)')
    expect(remote).toContain(
      'orca agent read orca_session_id:3f0c1c52-6f0e-4f8b-9a55-0c9a4f6f2f10 --environment env-1'
    )
  })
})

describe('quiet hours across midnight', () => {
  const quiet = { enabled: true, start: '22:00', end: '08:00' }
  const at = (hours: number, minutes = 0): number => hours * 60 + minutes

  it('holds from the evening start to the morning end and not a minute outside', () => {
    expect(quietHoursRemainingMs(quiet, at(21, 59))).toBe(0)
    expect(quietHoursRemainingMs(quiet, at(22))).toBe(10 * 60 * MINUTE)
    expect(quietHoursRemainingMs(quiet, at(23, 30), 30_000)).toBe(8.5 * 60 * MINUTE - 30_000)
    expect(quietHoursRemainingMs(quiet, at(0))).toBe(8 * 60 * MINUTE)
    expect(quietHoursRemainingMs(quiet, at(7, 59))).toBe(MINUTE)
    expect(quietHoursRemainingMs(quiet, at(8))).toBe(0)
    expect(quietHoursRemainingMs({ ...quiet, enabled: false }, at(23))).toBe(0)
  })
})
