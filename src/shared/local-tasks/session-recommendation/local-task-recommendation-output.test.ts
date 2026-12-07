import { describe, expect, it } from 'vitest'
import { buildLocalTaskIndex } from '../local-task-grouping'
import { localTaskDepth } from '../local-task-hierarchy'
import type { LocalTask, LocalTaskProject, LocalTaskStatusDef } from '../local-task-types'
import {
  LOCAL_TASK_RECOMMENDATION_FAILURE_CODES,
  parseLocalTaskRecommendationOutput,
  type LocalTaskRecommendationOutcome,
  type LocalTaskRecommendationOutputScope
} from './local-task-recommendation-output'
import { RecommendationDraft } from './local-task-recommendation-schemas'

function statuses(projectId: string): LocalTaskStatusDef[] {
  return [
    {
      id: `${projectId}-todo`,
      projectId,
      category: 'unstarted',
      name: 'Todo',
      color: 'gray',
      position: 0
    },
    {
      id: `${projectId}-doing`,
      projectId,
      category: 'started',
      name: 'Doing',
      color: 'blue',
      position: 1
    },
    {
      id: `${projectId}-done`,
      projectId,
      category: 'completed',
      name: 'Done',
      color: 'green',
      position: 2
    }
  ]
}

function project(id: string, prefix: string, repos: string[]): LocalTaskProject {
  return {
    id,
    name: id,
    prefix,
    aliases: [],
    repos,
    defaultRepoId: repos[0] ?? null,
    lastExecutionHostId: null,
    rules: { startMovesToInProgress: true, prMergedCompletes: false },
    statuses: statuses(id),
    createdAt: 1,
    updatedAt: 1,
    revision: 1
  }
}

function task(
  projectId: string,
  prefix: string,
  number: number,
  parent: number | null,
  status: 'todo' | 'doing' | 'done' = 'doing'
): LocalTask {
  return {
    id: `${prefix}-${number}-id`,
    projectId,
    number,
    ref: `${prefix}-${number}`,
    title: `${prefix} task ${number}`,
    description: '',
    criteria: [],
    statusId: `${projectId}-${status}`,
    priority: 0,
    labels: [],
    parentId: parent === null ? null : `${prefix}-${parent}-id`,
    createdAt: 1,
    updatedAt: number,
    revision: 1
  }
}

const SHOP = project('shop', 'SHOP', ['github:acme/shop'])
const BLOG = project('blog', 'BLOG', ['github:acme/blog'])
const TASKS = [
  task('shop', 'SHOP', 1, null),
  task('shop', 'SHOP', 2, 1),
  task('shop', 'SHOP', 3, 2),
  // A person may build deeper by hand; recommendations never go below level 3.
  task('shop', 'SHOP', 4, 3),
  task('shop', 'SHOP', 5, null, 'done'),
  task('blog', 'BLOG', 1, null)
]
const SCOPE: LocalTaskRecommendationOutputScope = {
  offeredRefs: TASKS.map((t) => t.ref),
  tasks: TASKS,
  projects: [SHOP, BLOG],
  orcaProject: { id: 'github:acme/shop', name: 'shop' }
}
const id = (ref: string) => `${ref}-id`

function parse(output: Record<string, unknown>, scope = SCOPE): LocalTaskRecommendationOutcome {
  return parseLocalTaskRecommendationOutput(JSON.stringify(output), scope)
}

/** The invariant: only real, open tasks; parents at most level 2 in the draft's project. */
function expectSound(
  outcome: LocalTaskRecommendationOutcome,
  scope: LocalTaskRecommendationOutputScope
) {
  if (outcome.kind === 'failed') {
    expect(LOCAL_TASK_RECOMMENDATION_FAILURE_CODES).toContain(outcome.code)
    return
  }
  if (outcome.kind === 'none') {
    expect(Array.from(outcome.reason).length).toBeLessThanOrEqual(120)
    return
  }
  const draft = RecommendationDraft.parse(outcome.draft)
  const byId = new Map(scope.tasks.map((t) => [t.id, t]))
  const open = (taskId: string) => {
    const found = byId.get(taskId)
    return Boolean(found && !found.statusId.endsWith('-done'))
  }
  if (draft.kind === 'existing') {
    expect(open(draft.taskId)).toBe(true)
  }
  if (draft.kind === 'choose') {
    expect(new Set(draft.candidateIds).size).toBe(draft.candidateIds.length)
    expect(draft.candidateIds.every(open)).toBe(true)
  }
  const fresh = draft.kind === 'new' ? draft : draft.fallback
  expect(Array.from(fresh.task.title).length).toBeLessThanOrEqual(80)
  expect(Array.from(fresh.task.description).length).toBeLessThanOrEqual(600)
  if (fresh.projectId === null) {
    expect(fresh.newProject?.repoId).toBe(scope.orcaProject?.id)
    expect(scope.projects.map((p) => p.prefix)).not.toContain(fresh.newProject?.prefix)
  } else {
    expect(scope.projects.map((p) => p.id)).toContain(fresh.projectId)
  }
  if (fresh.parentId !== null) {
    const parent = byId.get(fresh.parentId)
    expect(parent?.projectId).toBe(fresh.projectId)
    const index = buildLocalTaskIndex(scope.projects, scope.tasks)
    expect(
      localTaskDepth(parent ?? { id: '', parentId: null }, index.tasksById)
    ).toBeLessThanOrEqual(2)
  }
}

/** Deterministic noise so a failure always reproduces. */
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

describe('parseLocalTaskRecommendationOutput', () => {
  it('maps the hand-picked hard cases to sound drafts or failures', () => {
    expect(parse({ decision: 'new', title: 'Export', parentRef: 'SHOP-3' })).toMatchObject({
      draft: { kind: 'new', projectId: 'shop', parentId: id('SHOP-2') }
    })
    expect(parse({ decision: 'new', title: 'Export', parentRef: 'shop-4' })).toMatchObject({
      draft: { kind: 'new', parentId: id('SHOP-2') }
    })
    expect(
      parse({ decision: 'existing', title: 'Export', taskRef: 'SHOP-2', parentRef: 'BLOG-1' })
    ).toMatchObject({
      draft: {
        kind: 'existing',
        taskId: id('SHOP-2'),
        fallback: { projectId: 'shop', parentId: id('SHOP-2') }
      }
    })
    expect(parse({ decision: 'existing', title: 'Export', taskRef: 'SHOP-5' })).toMatchObject({
      draft: { kind: 'new', projectId: 'shop', parentId: null }
    })
    expect(
      parse({ decision: 'choose', title: 'Export', candidateRefs: ['SHOP-1', 'SHOP-99', 'SHOP-5'] })
    ).toMatchObject({ draft: { kind: 'existing', taskId: id('SHOP-1') } })
    expect(
      parse(
        { decision: 'new', title: 'Export', parentRef: 'SHOP-1' },
        { ...SCOPE, offeredRefs: [] }
      )
    ).toMatchObject({ draft: { kind: 'new', parentId: null } })
    expect(
      parse(
        { decision: 'new', title: '导出订单' },
        { ...SCOPE, orcaProject: { id: 'github:acme/sales-desk', name: 'sales desk' } }
      )
    ).toMatchObject({
      draft: {
        projectId: null,
        newProject: { name: 'sales desk', prefix: 'SD', repoId: 'github:acme/sales-desk' }
      }
    })
    expect(
      parse(
        { decision: 'new', title: 'x' },
        { ...SCOPE, projects: [], tasks: [], orcaProject: null }
      )
    ).toEqual({ kind: 'failed', code: 'no_project' })
    expect(parseLocalTaskRecommendationOutput('Sure! Here you go.', SCOPE)).toEqual({
      kind: 'failed',
      code: 'invalid_output'
    })
    expect(
      parseLocalTaskRecommendationOutput(
        '```json\n{"decision":"none","reason":"Just a question."}\n```',
        SCOPE
      )
    ).toEqual({ kind: 'none', reason: 'Just a question.' })
  })

  it('never yields a missing task, a level-4 task, a foreign parent or an invented project', () => {
    const next = random(181)
    const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]
    const refs = [...TASKS.map((t) => t.ref), 'SHOP-99', 'shop-2', ' BLOG-1 ', 'x', '', 'SHOP-']
    const texts = ['', 'Export orders', '导出'.repeat(70), 'a'.repeat(900), '  ', 'Fix\nlogin']
    const scopes = [
      SCOPE,
      { ...SCOPE, orcaProject: null },
      { ...SCOPE, orcaProject: { id: 'github:acme/new', name: 'new' } },
      { ...SCOPE, offeredRefs: ['SHOP-3', 'BLOG-1', 'SHOP-5'] },
      { ...SCOPE, projects: [], tasks: [] }
    ]
    for (let round = 0; round < 2_000; round += 1) {
      const output: Record<string, unknown> = {
        decision: pick(['new', 'existing', 'choose', 'none', 'maybe', 7]),
        title: pick([...texts, 42, null]),
        description: pick(texts),
        parentRef: pick([...refs, null]),
        taskRef: pick([...refs, null]),
        candidateRefs: [pick(refs), pick(refs), pick(refs), pick(refs)],
        reason: pick(texts)
      }
      const json = JSON.stringify(output)
      const raw = pick([
        json,
        `\`\`\`json\n${json}\n\`\`\``,
        `Here is the task:\n${json}\nThanks`,
        json.slice(0, Math.floor(next() * json.length)),
        '{}',
        'null'
      ])
      const scope = pick(scopes)
      expectSound(parseLocalTaskRecommendationOutput(raw, scope), scope)
    }
  })
})
