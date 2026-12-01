import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RendererStatusSender } from '../runtime/agent-status/renderer-status-sender'
import type {
  RendererStatusPublication,
  RendererStatusRecord
} from '../../../shared/agent-status/renderer-status-publication'

const idleRecord: RendererStatusRecord = {
  paneKey: 'tab:leaf',
  leafId: 'leaf',
  rendererPtyId: 'pty-a',
  row: {
    paneKey: 'tab:leaf',
    state: 'done',
    agentType: 'claude',
    prompt: 'idle done',
    stateStartedAt: 10,
    updatedAt: 20,
    stateHistory: []
  }
}

describe('renderer status sender re-entry snapshot recovery', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('re-publishes an unchanged idle row when graph acceptance requests a snapshot', async () => {
    const sent: RendererStatusPublication[] = []
    const sender = new RendererStatusSender(
      'renderer-epoch',
      (key) => (key === 'tab:leaf' ? idleRecord : null),
      () => ['tab:leaf'],
      async (batch) => {
        sent.push(batch)
        return { accepted: true }
      }
    )

    sender.graphAccepted(false)
    await vi.advanceTimersByTimeAsync(20)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ type: 'snapshot', seq: 1, rows: [idleRecord] })

    // Normal graph acceptance without snapshot request stays silent for unchanged idle rows.
    sender.graphAccepted(false)
    await vi.advanceTimersByTimeAsync(50)
    expect(sent).toHaveLength(1)

    // When main detects a transiently dropped occupant re-entered, graphAccepted(true) triggers a snapshot.
    sender.graphAccepted(true)
    await vi.advanceTimersByTimeAsync(20)
    expect(sent).toHaveLength(2)
    expect(sent[1]).toMatchObject({ type: 'snapshot', seq: 2, rows: [idleRecord] })

    sender.stop()
  })
})
