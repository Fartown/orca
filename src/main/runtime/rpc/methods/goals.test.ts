import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { GOAL_METHOD_NAMES, type GoalStatus } from '../../../../shared/goals/goal-control-contract'
import {
  GoalEditorDraftListSchema,
  type GoalEditorDraftContent
} from '../../../../shared/goals/goal-editor-draft-contract'
import { offeredGoalGuardAgents } from '../../../../shared/goals/goal-guard-agents'
import { GoalStatusResult } from '../../../../shared/goals/goal-rpc-results'
import { WEB_RUNTIME_CLIENT_CAPABILITIES } from '../../../../shared/remote-runtime/protocol/web-runtime-client-capabilities'
import { remoteRuntimeClientCapabilities } from '../../../../shared/remote-runtime/remote-runtime-client-capabilities'
import type { GoalControlService } from '../../../goals/goal-control-service'
import { GoalEditorDraftStore } from '../../../goals/goal-editor-draft-store'
import type { RpcContext, RpcMethod } from '../core'
import { GOAL_METHODS, goalFeatureReadinessRegistry } from './goals'
import { ALL_RPC_METHODS } from './rpc-method-registry'

afterEach(() => {
  goalFeatureReadinessRegistry.setUnavailable('service-stopped')
})

describe('Goal runtime RPC manifest', () => {
  it('registers exactly the contract methods and answers status without a service', () => {
    expect(GOAL_METHODS.map((method) => method.name)).toEqual([...GOAL_METHOD_NAMES])
    expect(
      ALL_RPC_METHODS.filter((method) =>
        (GOAL_METHOD_NAMES as readonly string[]).includes(method.name)
      )
    ).toHaveLength(GOAL_METHOD_NAMES.length)
    expect(call('goals.status', { authorityExecutionHostId: 'local' }, {})).toMatchObject({
      status: 'unavailable',
      reason: expect.stringMatching(/^service-/),
      supports: { localTerminal: true, ssh: false }
    })
  })

  it('reports degraded hook evidence and a missing driver bundle distinctly', () => {
    const service = {} as GoalControlService
    const stop = goalFeatureReadinessRegistry.register(service, {
      driverEntry: 'ready',
      hookEvidence: 'disabled'
    })
    expect(call('goals.status', { authorityExecutionHostId: 'local' }, {})).toMatchObject({
      status: 'degraded',
      reason: 'hook-disabled'
    })
    stop()
    goalFeatureReadinessRegistry.register(service, {
      driverEntry: 'missing',
      hookEvidence: 'ready'
    })
    expect(call('goals.status', { authorityExecutionHostId: 'local' }, {})).toMatchObject({
      status: 'unavailable',
      reason: 'driver-bundle-missing'
    })
  })

  it('refuses paired second-hop routing and never falls back locally for a disconnected SSH host', () => {
    expect(() =>
      call(
        'goals.status',
        { authorityExecutionHostId: 'ssh:known' },
        { clientId: 'phone', clientKind: 'runtime', pairedDeviceId: 'device' }
      )
    ).toThrow(/Orca Server connection/)
    expect(() => call('goals.status', { authorityExecutionHostId: 'ssh:known' }, {})).toThrow(
      /Orca Server connection/
    )
    expect(() =>
      call('goals.list', { authorityExecutionHostId: 'local', filter: 'all' }, {})
    ).toThrow(/unavailable/)
  })

  it('validates params through the shared contract schema', () => {
    const method = GOAL_METHODS.find((entry) => entry.name === 'goals.control') as RpcMethod
    expect(
      method.params?.safeParse({ authorityExecutionHostId: 'local', action: 'stop' }).success
    ).toBe(false)
  })
})

describe('a TRAE guard across versions', () => {
  it('offers TRAE only where the host runs it, and hides TRAE records from a client that cannot parse them', async () => {
    const home = await mkdtemp(join(tmpdir(), 'goal-guard-compat-'))
    try {
      const store = new GoalEditorDraftStore(home, {
        get: async () => null,
        cancel: async () => null
      })
      const codexDraft = randomUUID()
      const traeDraft = randomUUID()
      await store.save({ editorDraftId: codexDraft, expectedRevision: 0, content: draft('codex') })
      await store.save({ editorDraftId: traeDraft, expectedRevision: 0, content: draft('trae') })
      const revisions = [
        { specRevision: 1, savedAt: 1, spec: { judge: 'codex' } },
        { specRevision: 2, savedAt: 2, spec: { judge: 'trae' } }
      ]
      const service = { editorDrafts: store, versions: async () => ({ items: revisions }) }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these two methods read only editorDrafts and versions.
      goalFeatureReadinessRegistry.register(service as unknown as GoalControlService, {
        driverEntry: 'ready',
        hookEvidence: 'ready'
      })
      const host = { authorityExecutionHostId: 'local' }
      const revisionList = z.object({ items: z.array(z.object({ specRevision: z.number() })) })
      const read = async (context: Partial<RpcContext>) => ({
        drafts: GoalEditorDraftListSchema.parse(await call('goals.listEditorDrafts', host, context))
          .items.map((item) => item.editorDraftId)
          .sort(),
        revisions: revisionList
          .parse(await call('goals.versions', { ...host, goalId: randomUUID() }, context))
          .items.map((item) => item.specRevision)
      })

      const older = { clientKind: 'runtime' as const, clientCapabilities: [] }
      expect(await read(older)).toEqual({ drafts: [codexDraft], revisions: [1] })
      const everything = { drafts: [codexDraft, traeDraft].sort(), revisions: [1, 2] }
      expect(await read({})).toEqual(everything)
      expect(
        await read({ clientKind: 'runtime', clientCapabilities: remoteRuntimeClientCapabilities() })
      ).toEqual(everything)
      expect(
        await read({
          clientKind: 'runtime',
          clientCapabilities: [...WEB_RUNTIME_CLIENT_CAPABILITIES]
        })
      ).toEqual(everything)

      const status = GoalStatusResult.parse(call('goals.status', host, {}))
      expect(offeredGoalGuardAgents(status.supports)).toEqual(['claude', 'codex', 'trae'])
      const olderHost: GoalStatus['supports'] = {
        localTerminal: true,
        structured: false,
        ssh: false,
        wsl: false
      }
      expect(offeredGoalGuardAgents(olderHost)).toEqual(['claude', 'codex'])
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })
})

function draft(judge: GoalEditorDraftContent['fields']['judge']): GoalEditorDraftContent {
  return {
    fields: {
      objective: `guarded by ${judge}`,
      criteria: [],
      acceptanceDocument: '',
      acceptanceText: '',
      extraChecks: '',
      checkAll: false,
      onBlocked: 'ask',
      judge,
      maxTurns: '',
      maxMinutes: '',
      checkTimeoutSeconds: '900'
    },
    target: { worktreeId: 'folder:test', paneKey: null },
    goalId: null,
    documentContext: null,
    generation: null,
    operationId: randomUUID(),
    archived: false
  }
}

function call(name: string, params: unknown, context: Partial<RpcContext>): unknown {
  const method = GOAL_METHODS.find((entry) => entry.name === name) as RpcMethod
  const parsed = method.params ? method.params.parse(params) : params
  return method.handler(parsed, context as RpcContext)
}
