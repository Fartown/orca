import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AGENT_STATUS_STALE_AFTER_MS } from '../../shared/agent-status/contracts/agent-status-freshness'
import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { RuntimeMobileSessionTerminalTab } from '../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import { TerminalLineRing } from '../runtime/terminal/output/tail/terminal-line-ring'
import type { RuntimePtyWorktreeRecord } from '../runtime/terminal/records/runtime-terminal-state-records'
import { buildRuntimeMobileAgentStatus } from '../runtime/session-lifecycle/projection/runtime-mobile-agent-status-builder'

const TAB_ID = '56f27d72-c80b-45c3-afef-4c3519738393'
const LEAF_ID = '1cb77477-7cdd-4786-898c-d70de1c80eed'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`
const NOW = Date.UTC(2026, 11, 1, 3, 0, 0)
const STALE_AT = NOW - AGENT_STATUS_STALE_AFTER_MS - 60_000

const baseTab: RuntimeMobileSessionTerminalTab = {
  type: 'terminal',
  id: `${TAB_ID}::${LEAF_ID}`,
  title: '模型输出格式',
  parentTabId: TAB_ID,
  leafId: LEAF_ID,
  isActive: false
}

function makePty(overrides: Partial<RuntimePtyWorktreeRecord> = {}): RuntimePtyWorktreeRecord {
  return {
    ptyId: 'wt@@P0gbbJJR',
    incarnationId: 'inc-1',
    worktreeId: 'wt-octo',
    connectionId: null,
    runtimeSessionOwned: false,
    isWsl: null,
    wslDistro: null,
    launchConfig: null,
    launchToken: null,
    launchIncarnationId: null,
    launchAgent: null,
    launchCommandAgent: null,
    agentSessionOwners: [],
    foregroundAgent: null,
    connected: true,
    disconnectedAt: null,
    lastExitCode: null,
    lastExitCause: null,
    lastAgentStatus: null,
    lastAgentStatusObservedLive: false,
    lastAgentStatusStartedAtEpochMs: null,
    lastAgentStatusRichInvalidatedAtEpochMs: null,
    lastOscTitle: '模型输出格式',
    lastOscTitleAt: 1,
    lastOscTitleEpochMs: STALE_AT,
    managementTitle: null,
    managementTitleAt: null,
    controllerTitle: null,
    title: '模型输出格式',
    titleUpdatedAt: 1,
    lastOutputAt: null,
    tailBuffer: new TerminalLineRing(),
    tailTranscriptBuffer: new TerminalLineRing(),
    tailTranscriptChars: 0,
    tailPartialLine: '',
    tailPendingAnsi: '',
    tailRedrawCursor: null,
    tailTruncated: false,
    tailLinesTotal: 0,
    tailPreview: '',
    waitBlockedAt: null,
    ...overrides
  }
}

function makeStaleDoneHookRow(
  overrides: Partial<AgentStatusIpcPayload> = {}
): AgentStatusIpcPayload {
  return {
    state: 'done',
    prompt: '确认 3D 模型输出格式',
    agentType: 'claude',
    model: 'agy-cli/gemini-4-neon',
    lastAssistantMessage: '建议保留 GLB 预览件。',
    paneKey: PANE_KEY,
    tabId: TAB_ID,
    worktreeId: 'wt-octo',
    connectionId: null,
    receivedAt: STALE_AT,
    evidenceObservedAt: STALE_AT,
    stateStartedAt: STALE_AT - 500,
    turnEndedAt: STALE_AT - 500,
    turnEndDisposition: 'identified',
    providerSession: {
      key: 'session_id',
      id: '916f65ec-dc69-4f53-ba08-8009be1323ff',
      transcriptPath: '/tmp/916f65ec.jsonl',
      cwd: '/tmp/octo'
    },
    orcaSessionId: '9df4e2be-9922-4ad3-8949-ae4d52ba3621',
    ...overrides
  }
}

const host = {
  getPaneKey: () => PANE_KEY,
  getLeaf: () => null,
  getTrackedTitle: () => null
}

describe('fallback done agent status past live freshness window', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('preserves agentType and done display metadata for an idle live agent past 30 minutes', () => {
    const result = buildRuntimeMobileAgentStatus(
      makePty(),
      baseTab,
      'term_1',
      null,
      () => [makeStaleDoneHookRow()],
      host
    )
    expect(result.agentStatus).toMatchObject({
      state: 'done',
      agentType: 'claude',
      model: 'agy-cli/gemini-4-neon',
      prompt: '确认 3D 模型输出格式',
      lastAssistantMessage: '建议保留 GLB 预览件。',
      providerSession: {
        id: '916f65ec-dc69-4f53-ba08-8009be1323ff'
      }
    })
  })

  it('names no agent and copies no stale done display fields under a shell title, where the agent quit', () => {
    const result = buildRuntimeMobileAgentStatus(
      makePty({ lastOscTitle: 'zsh', title: 'zsh' }),
      baseTab,
      'term_1',
      null,
      () => [makeStaleDoneHookRow()],
      host
    )
    expect(result.agentStatus).toMatchObject({ state: 'done', prompt: '' })
    expect(result.agentStatus?.agentType).toBeUndefined()
    expect(result.agentStatus?.model).toBeUndefined()
    expect(result.agentStatus?.lastAssistantMessage).toBeUndefined()
  })

  it('does not reuse stale done metadata after a newer title working turn started', () => {
    const result = buildRuntimeMobileAgentStatus(
      makePty({
        lastAgentStatus: 'idle',
        lastAgentStatusWorkingStartedAtEpochMs: STALE_AT + 10_000,
        lastOscTitleEpochMs: STALE_AT + 20_000
      }),
      baseTab,
      'term_1',
      null,
      () => [makeStaleDoneHookRow()],
      host
    )
    expect(result.agentStatus).toMatchObject({
      state: 'done',
      agentType: 'claude',
      prompt: ''
    })
    expect(result.agentStatus?.model).toBeUndefined()
    expect(result.agentStatus?.lastAssistantMessage).toBeUndefined()
  })

  it('names no agent and invents no done metadata for a providerSessionOnly row, whose agent ended', () => {
    const result = buildRuntimeMobileAgentStatus(
      makePty(),
      baseTab,
      'term_1',
      null,
      () => [makeStaleDoneHookRow({ providerSessionOnly: true })],
      host
    )
    expect(result.agentStatus).toMatchObject({ state: 'done', prompt: '' })
    expect(result.agentStatus?.agentType).toBeUndefined()
    expect(result.agentStatus?.model).toBeUndefined()
    expect(result.agentStatus?.lastAssistantMessage).toBeUndefined()
  })
})
