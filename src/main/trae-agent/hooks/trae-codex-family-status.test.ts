import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentHookServer } from '../../agent-hooks/server/agent-hook-server'
import {
  buildBody,
  PANE,
  postHookEvent
} from '../../agent-hooks/server/testing/server.test-fixtures'

vi.mock('../../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../../telemetry/cohort-classifier', () => ({ getCohortAtEmit: () => ({}) }))

let server: AgentHookServer
let userDataPath: string

beforeEach(async () => {
  userDataPath = mkdtempSync(join(tmpdir(), 'orca-trae-codex-family-'))
  server = new AgentHookServer()
  await server.start({ env: 'production', userDataPath })
})

afterEach(() => {
  server.stop()
  rmSync(userDataPath, { recursive: true, force: true })
})

// TRAE CLI is a Codex fork: its rows take Codex's turn machinery and never lose their own agent.
describe.each(['codex', 'trae'] as const)('%s async question skip', (agent) => {
  it('works again behind the skipped question and keeps its agent', async () => {
    const post = async (payload: Record<string, unknown>) => {
      const body = buildBody({ session_id: 'session-1', turn_id: 'turn-1', ...payload })
      expect((await postHookEvent(server, body, `/hook/${agent}`)).status).toBe(204)
    }
    await post({ hook_event_name: 'UserPromptSubmit', prompt: 'Build the cache' })
    const question = {
      tool_name: 'request_user_input_async',
      tool_use_id: 'call-1',
      tool_input: { questions: [{ title: 'SQLite or Postgres?' }] }
    }
    await post({ hook_event_name: 'PreToolUse', ...question })
    await post({ hook_event_name: 'PostToolUse', ...question })
    expect(server.getStatusSnapshotForPane(PANE)[0]).toMatchObject({
      state: 'waiting',
      agentType: agent
    })

    // The skip fences on the turn prompt alone, as the host RPC sends it.
    const skipped = server.inferQuestionAnswered({
      paneKey: PANE,
      baselineUpdatedAt: 0,
      baselineStateStartedAt: 0,
      baselinePrompt: 'Build the cache',
      baselineAgentType: agent,
      codexSkip: true
    })

    expect(skipped).toBe(true)
    expect(server.getStatusSnapshotForPane(PANE)[0]).toMatchObject({
      state: 'working',
      agentType: agent
    })
  })
})
