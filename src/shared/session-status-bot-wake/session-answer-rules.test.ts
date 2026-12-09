import { describe, expect, it } from 'vitest'
import {
  answerOfPaneChange,
  forgetUntoldQuestions,
  rememberToldQuestions
} from './session-answer-rules'
import type { SessionStopNotice } from './session-stop-notice-text'

function notice(paneKey: string, kind: SessionStopNotice['kind']): SessionStopNotice {
  return {
    paneKey,
    kind,
    stateStartedAt: 1,
    host: 'mac',
    environmentId: null,
    project: null,
    workspace: 'octo',
    sessionName: 'templates',
    orcaSessionId: null,
    lastPrompt: '',
    lastReply: '',
    question: 'Who re-uploads the 108 templates?'
  }
}

describe('answerOfPaneChange', () => {
  it('answers only a delivered waiting stay, once, when its pane goes back to work', () => {
    const told = rememberToldQuestions(new Map(), [
      notice('a', 'needs-input'),
      notice('b', 'turn-finished')
    ])
    const back = { kind: 'moved', transition: null, to: 'working' } as const

    const first = answerOfPaneChange(told, { ...back, paneKey: 'a' })
    expect(first.answered?.paneKey).toBe('a')
    expect(answerOfPaneChange(first.told, { ...back, paneKey: 'a' }).answered).toBeNull()

    // A finished turn asked nothing; a pane never told (its notice was dropped) has nothing to answer.
    expect(answerOfPaneChange(told, { ...back, paneKey: 'b' }).answered).toBeNull()
    expect(answerOfPaneChange(told, { ...back, paneKey: 'c' }).answered).toBeNull()

    // A new question, a finish or a closed pane ends the stay without an answer.
    for (const moved of [
      { kind: 'moved', paneKey: 'a', transition: 'needs-input', to: 'needs-you' },
      { kind: 'moved', paneKey: 'a', transition: 'turn-finished', to: 'done' },
      { kind: 'moved', paneKey: 'a', transition: null }
    ] as const) {
      const ended = answerOfPaneChange(told, moved)
      expect(ended.answered).toBeNull()
      expect(answerOfPaneChange(ended.told, { ...back, paneKey: 'a' }).answered).toBeNull()
    }

    // Observing the same phase again is not a move.
    expect(
      answerOfPaneChange(told, { kind: 'observed', paneKey: 'a', phase: 'working' }).told
    ).toBe(told)
  })

  it('forgets only the very stay whose send failed', () => {
    const back = { kind: 'moved', paneKey: 'a', transition: null, to: 'working' } as const
    const first = notice('a', 'needs-input')
    const sending = rememberToldQuestions(new Map(), [first])

    expect(answerOfPaneChange(forgetUntoldQuestions(sending, [first]), back).answered).toBeNull()

    // A newer stay told while the failed send settled is still answered.
    const newer = { ...first, stateStartedAt: 2 }
    const retold = forgetUntoldQuestions(rememberToldQuestions(sending, [newer]), [first])
    expect(answerOfPaneChange(retold, back).answered).toBe(newer)
  })
})
