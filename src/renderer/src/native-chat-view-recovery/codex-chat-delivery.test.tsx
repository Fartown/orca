// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNativeChatPtyComposerSend } from '../components/native-chat/composer/submit/use-native-chat-pty-composer-send'
import {
  NATIVE_CHAT_UNCONFIRMED_SEND_HOLD_MS,
  useNativeChatPendingDelivery
} from '../components/native-chat/session/terminal/delivery/use-native-chat-pending-delivery'
import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import { AGENT_TUI_CLEAR_INPUT_MAX } from '../../../shared/agent-launch/startup/agent-tui-input-clear'
import { durableChatServesAgent } from './durable-chat-agent-gate'

const writes = vi.hoisted(() => ({
  verified: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  unverified: vi.fn(() => true),
  clearDraft: vi.fn()
}))

vi.mock('@/runtime/hosted-terminals/input/runtime-terminal-verified-input', () => ({
  sendRuntimePtyInputVerified: writes.verified
}))
vi.mock('@/runtime/hosted-terminals/input/runtime-terminal-input-send', () => ({
  sendRuntimePtyInput: writes.unverified
}))
vi.mock('@/store', () => ({
  useAppStore: { getState: () => ({ clearNativeChatLaunchDraft: writes.clearDraft }) }
}))
vi.mock('@/components/native-chat/telemetry/native-chat-telemetry', () => ({
  emitNativeChatMessageSent: vi.fn()
}))
vi.mock('../components/native-chat/drafts/native-chat-composer-draft-store', () => ({
  readNativeChatComposerDraft: () => ({ document: undefined, pastedTextFiles: [] })
}))

const message = 'delivery probe'
// An unreadable input line is cleared by its own acknowledged write before the body.
const clearCall = (ptyId: string) => [ptyId, AGENT_TUI_CLEAR_INPUT_MAX, 'driving', undefined]
// Every write carries queue-ownership options; only the settlement policy is under test.
const settlementOf = (call: unknown[] | undefined) =>
  (call?.[3] as { requireWriteSettlement?: boolean } | undefined)?.requireWriteSettlement
const writeCalls = () =>
  writes.verified.mock.calls.map((call) => [call[0], call[1], call[2], settlementOf(call)])
const noMessages: NativeChatMessage[] = []
// The pending-echo cache and the per-PTY send queue are module state, so each case owns its pane and PTY.
let caseNumber = 0
const ownPty = (ptyId: string) => `${ptyId}-${caseNumber}`

function renderSend(ptyId: string, agent: 'codex' | 'claude' = 'codex', imagePaths: string[] = []) {
  const paneKey = `tab-${caseNumber}:leaf`
  return renderHook(
    ({ messages }) => {
      const delivery = useNativeChatPendingDelivery({
        paneKey,
        agent,
        session: { messages, readPhase: 'ready', sessionId: 'session-1' }
      })
      const send = useNativeChatPtyComposerSend({
        agent,
        draft: message,
        draftScopeKey: paneKey,
        imageAttachments: imagePaths.map((path) => ({ path })),
        disabled: false,
        isDispatchingSessionOption: false,
        launchDraftResolved: true,
        resolveTarget: () => ({ ptyId }),
        classifySend: () => 'chat',
        onOptimisticSend: delivery.record,
        optimisticSendOutcome: delivery,
        sessionOptionsSurface: null,
        terminalTabId: 'tab',
        trackPendingSend: vi.fn(),
        setDraft: vi.fn(),
        setCaret: vi.fn(),
        clearSkillOrigin: vi.fn(),
        clearImageAttachments: vi.fn(),
        setNotice: vi.fn()
      })
      return { delivery, send }
    },
    { initialProps: { messages: noMessages } }
  )
}

beforeEach(() => {
  caseNumber += 1
  vi.useFakeTimers()
  vi.clearAllMocks()
  writes.verified.mockResolvedValue(true)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Codex terminal chat delivery truth', () => {
  it('preserves the existing Claude acknowledgment policy', async () => {
    const ptyId = ownPty('local@@pty')
    const { result } = renderSend(ptyId, 'claude')
    await act(async () => result.current.send())
    await act(() => vi.advanceTimersByTimeAsync(140))
    expect(writeCalls()).toEqual([clearCall(ptyId), [ptyId, message, 'driving', undefined]])
  })

  it.each(['local@@pty', 'ssh:host@@pty', 'remote:host@@terminal'])(
    'keeps a refused message with a failure notice, without sending Enter: %s',
    async (host) => {
      const ptyId = ownPty(host)
      writes.verified.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
      const { result } = renderSend(ptyId)
      await act(async () => result.current.send())
      await act(() => vi.advanceTimersByTimeAsync(140))
      expect(writeCalls()).toEqual([clearCall(ptyId), [ptyId, message, 'driving', true]])
      expect(result.current.delivery.pending[0]).toMatchObject({
        text: message,
        delivery: 'rejected'
      })
      expect([...result.current.delivery.notices.values()][0]?.text).toBe('Message not sent')
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(writes.verified).toHaveBeenCalledTimes(2)
    }
  )

  it('waits for body acceptance before scheduling Enter', async () => {
    const body = Promise.withResolvers<boolean>()
    writes.verified.mockResolvedValueOnce(true).mockReturnValueOnce(body.promise)
    const { result } = renderSend(ownPty('remote:host@@terminal'))
    act(() => result.current.send())
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(writes.verified.mock.calls.map((call) => call[1])).toEqual([
      AGENT_TUI_CLEAR_INPUT_MAX,
      message
    ])
    await act(async () => body.resolve(true))
    await act(() => vi.advanceTimersByTimeAsync(499))
    expect(writes.verified).toHaveBeenCalledTimes(2)
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(writes.verified).toHaveBeenCalledTimes(3)
    expect(writes.verified.mock.calls[2]?.[1]).toBe('\r')
  })

  it('keeps image attachments with a refused image write and does not submit', async () => {
    writes.verified.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    const { result } = renderSend(ownPty('remote:host@@terminal'), 'codex', [
      '/tmp/delivery-fixture.png'
    ])
    await act(async () => result.current.send())
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(writes.verified).toHaveBeenCalledTimes(2)
    expect(settlementOf(writes.verified.mock.calls[1])).toBe(true)
    expect(result.current.delivery.pending[0]).toMatchObject({
      text: message,
      imagePaths: ['/tmp/delivery-fixture.png'],
      delivery: 'rejected'
    })
  })

  it('flags a lost acknowledgment without replaying the body', async () => {
    writes.verified.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('reply lost'))
    const { result } = renderSend(ownPty('remote:host@@terminal'))
    await act(async () => result.current.send())
    await act(() => vi.advanceTimersByTimeAsync(140))
    await act(() => vi.advanceTimersByTimeAsync(NATIVE_CHAT_UNCONFIRMED_SEND_HOLD_MS))
    expect(result.current.delivery.pending[0]).toMatchObject({
      text: message,
      delivery: 'unconfirmed'
    })
    expect(writes.verified.mock.calls.filter((call) => call[1] === message)).toHaveLength(1)
  })

  it('reconciles a successful send against its provider transcript', async () => {
    const { result, rerender } = renderSend(ownPty('local@@pty'))
    await act(async () => result.current.send())
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(writes.verified.mock.calls.map((call) => call[1])).toEqual([
      AGENT_TUI_CLEAR_INPUT_MAX,
      message,
      '\r'
    ])
    expect(result.current.delivery.pending).toHaveLength(1)
    rerender({
      messages: [
        {
          id: 'provider-user',
          role: 'user',
          blocks: [{ type: 'text', text: message }],
          timestamp: Date.now(),
          source: 'transcript'
        },
        {
          id: 'provider-answer',
          role: 'assistant',
          blocks: [{ type: 'text', text: 'received' }],
          timestamp: Date.now() + 1,
          source: 'transcript'
        }
      ]
    })
    expect(result.current.delivery.pending).toEqual([])
    expect(result.current.delivery.notices.size).toBe(0)
  })
})

describe('durable submit admission', () => {
  // The host refuses durable submit on a legacy ssh: relay terminal; TRAE sent plainly there before.
  it('keeps the plain send for TRAE on a legacy SSH relay and leaves Codex unchanged', () => {
    expect(durableChatServesAgent('trae', 'ssh:host@@pty')).toBe(false)
    expect(durableChatServesAgent('trae', 'local@@pty')).toBe(true)
    expect(durableChatServesAgent('codex', 'ssh:host@@pty')).toBe(true)
  })
})
