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
import type { GoalRecord } from '../../../../shared/goals/goal-store-records'
import { GoalControlService } from '../../../goals/goal-control-service'
import { DESKTOP_RENDERER_RUNTIME_CLIENT_CAPABILITIES } from '../../../ipc/runtime-client/desktop-renderer-runtime-capabilities'
import { GoalStore } from '../../../goals/goal-store'
import type { RpcContext, RpcMethod } from '../core'
import { GOAL_METHODS, goalFeatureReadinessRegistry } from './goals'
import { loadAllRpcMethods } from './rpc-method-registry'

afterEach(() => {
  goalFeatureReadinessRegistry.setUnavailable('service-stopped')
})

describe('Goal runtime RPC manifest', () => {
  it('registers exactly the contract methods and answers status without a service', async () => {
    expect(GOAL_METHODS.map((method) => method.name)).toEqual([...GOAL_METHOD_NAMES])
    expect(
      (await loadAllRpcMethods()).filter((method) =>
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
  it('offers TRAE only where the host runs it, and keeps TRAE goals and drafts from a client that cannot parse them', async () => {
    const home = await mkdtemp(join(tmpdir(), 'goal-guard-compat-'))
    try {
      const store = new GoalStore(home)
      const service = new GoalControlService({
        store,
        terminals: {
          showTerminal: async () => {
            throw new Error('no terminal in this test')
          }
        },
        hooks: { getStatusSnapshotForPane: () => [] },
        launcher: {
          entryPath: join(home, 'goal-driver.js'),
          launch: async () => {
            throw new Error('no driver in this test')
          }
        },
        userDataPath: home,
        inspectDriver: async () => ({ status: 'exited' })
      })
      const codexGoal = randomUUID()
      const traeGoal = randomUUID()
      await store.writeRecord(goalRecord(codexGoal, 'codex', 1))
      // TRAE became this goal's guard in its second definition.
      await store.appendVersion(traeGoal, { specRevision: 1, savedAt: 1, spec: spec('codex') })
      await store.writeRecord(goalRecord(traeGoal, 'trae', 2))
      const codexDraft = randomUUID()
      const traeDraft = randomUUID()
      await service.editorDrafts.save({
        editorDraftId: codexDraft,
        expectedRevision: 0,
        content: draft('codex')
      })
      await service.editorDrafts.save({
        editorDraftId: traeDraft,
        expectedRevision: 0,
        content: draft('trae')
      })
      goalFeatureReadinessRegistry.register(service, {
        driverEntry: 'ready',
        hookEvidence: 'ready'
      })
      const host = { authorityExecutionHostId: 'local' }
      const ids = z.object({ items: z.array(z.object({ goalId: z.string() })) })
      const revisionList = z.object({ items: z.array(z.object({ specRevision: z.number() })) })
      const open = (name: string, params: object, context: Partial<RpcContext>) =>
        Promise.resolve()
          .then(() => call(name, { ...host, ...params }, context))
          .then(
            (result) => (result === null ? 'missing' : 'opened'),
            (error: Error) => error.message
          )
      const read = async (context: Partial<RpcContext>) => ({
        goals: ids
          .parse(await call('goals.list', { ...host, filter: 'all' }, context))
          .items.map((item) => item.goalId)
          .sort(),
        drafts: GoalEditorDraftListSchema.parse(await call('goals.listEditorDrafts', host, context))
          .items.map((item) => item.editorDraftId)
          .sort(),
        revisions: revisionList
          .parse(await call('goals.versions', { ...host, goalId: traeGoal }, context))
          .items.map((item) => item.specRevision),
        opened: [
          await open('goals.get', { goalId: codexGoal }, context),
          await open('goals.getEditorDraft', { editorDraftId: codexDraft }, context),
          await open('goals.get', { goalId: traeGoal }, context),
          await open('goals.getEditorDraft', { editorDraftId: traeDraft }, context)
        ]
      })

      const older = { clientKind: 'runtime' as const, clientCapabilities: [] }
      const upgrade = 'Update Orca to view goals guarded by TRAE.'
      expect(await read(older)).toEqual({
        goals: [codexGoal],
        drafts: [codexDraft],
        revisions: [1],
        // An older paired CLI reads a goal raw to stop it, so a goal by id stays readable.
        opened: ['opened', 'opened', 'opened', upgrade]
      })
      const everything = {
        goals: [codexGoal, traeGoal].sort(),
        drafts: [codexDraft, traeDraft].sort(),
        revisions: [1, 2],
        opened: ['opened', 'opened', 'opened', 'opened']
      }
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
      expect(
        await read({
          clientKind: 'runtime',
          clientCapabilities: [...DESKTOP_RENDERER_RUNTIME_CLIENT_CAPABILITIES]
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

function spec(judge: GoalRecord['spec']['judge']): GoalRecord['spec'] {
  return {
    objective: `guarded by ${judge}`,
    criteria: [],
    acceptanceText: '',
    extraChecks: [],
    checkAll: false,
    onBlocked: 'ask',
    judge
  }
}

function goalRecord(
  goalId: string,
  judge: GoalRecord['spec']['judge'],
  specRevision: number
): GoalRecord {
  const worktree = '/tmp/goal-guard-compat'
  return {
    version: 1,
    goalId,
    authorityExecutionHostId: 'local',
    createdAt: 1,
    updatedAt: 2,
    binding: { worktree, terminal: 'term', expectedIncarnationId: 'inc' },
    workspace: { selector: worktree, path: worktree, worktreeId: null },
    spec: spec(judge),
    budget: { maxTurns: 5, maxMinutes: 30, checkTimeoutSeconds: 60 },
    specRevision,
    runtimeFence: 0,
    continuation: 'paused',
    archived: false,
    legacyKey: null,
    currentRun: null,
    lastOperationId: null
  }
}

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
