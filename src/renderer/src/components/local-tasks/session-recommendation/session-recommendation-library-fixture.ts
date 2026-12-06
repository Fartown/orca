import type {
  LocalTaskSessionLink,
  LocalTaskLinks
} from '../../../../../shared/local-tasks/local-task-link-types'
import type {
  LocalTask,
  LocalTaskProject
} from '../../../../../shared/local-tasks/local-task-types'
import type {
  LocalTaskRecommendation,
  NewTaskDraft,
  RecommendationDraft
} from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTaskEndpointKey } from '@/local-tasks/local-task-endpoints'
import type { Worktree } from '../../../../../shared/worktree/types'
import { localTasksDomainStore } from '@/local-tasks/local-tasks-domain-store'

// Fictional data for the recommendation fixtures: a "商城" library with SHOP tasks.
const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
export const FIXTURE_NOW = Date.now()

export const SHOP: LocalTaskProject = {
  id: 'shop',
  repos: ['github:acme/shop'],
  name: '商城',
  prefix: 'SHOP',
  aliases: [],
  defaultRepoId: 'github:acme/shop',
  lastExecutionHostId: null,
  rules: { startMovesToInProgress: true, prMergedCompletes: true },
  statuses: [
    {
      id: 'todo',
      projectId: 'shop',
      category: 'unstarted',
      name: '待办',
      color: 'gray',
      position: 0
    },
    {
      id: 'doing',
      projectId: 'shop',
      category: 'started',
      name: '进行中',
      color: 'yellow',
      position: 1
    },
    {
      id: 'review',
      projectId: 'shop',
      category: 'review',
      name: '待验收',
      color: 'blue',
      position: 2
    },
    {
      id: 'done',
      projectId: 'shop',
      category: 'completed',
      name: '完成',
      color: 'green',
      position: 3
    }
  ],
  createdAt: FIXTURE_NOW - 40 * DAY,
  updatedAt: FIXTURE_NOW - 40 * DAY,
  revision: 1
}

function task(number: number, title: string, extra: Partial<LocalTask> = {}): LocalTask {
  return {
    id: `shop-${number}`,
    projectId: 'shop',
    number,
    ref: `SHOP-${number}`,
    title,
    description: '',
    criteria: [],
    statusId: 'doing',
    priority: 2,
    labels: [],
    parentId: null,
    createdAt: FIXTURE_NOW - 10 * DAY,
    updatedAt: FIXTURE_NOW - DAY,
    revision: 1,
    ...extra
  }
}

export const EXPORT = task(12, '订单导出', { updatedAt: FIXTURE_NOW - 2 * 60 * MINUTE })
export const EXPORT_ASYNC = task(13, '导出文件改用异步生成', {
  parentId: EXPORT.id,
  updatedAt: FIXTURE_NOW - 40 * MINUTE,
  latestProgress: {
    kind: 'turn-ended',
    body: '导出改成后台任务生成文件，完成后发站内信；大于 5 万行时分片。',
    at: FIXTURE_NOW - 40 * MINUTE,
    sessionLinkId: null
  }
})
export const EXPORT_BUTTON = task(14, '导出按钮样式', { parentId: EXPORT.id, statusId: 'todo' })
export const HOME_JANK = task(15, '排查首页卡顿', { updatedAt: FIXTURE_NOW - 3 * DAY })
export const PAY_RETRY = task(9, '支付回调重试', { updatedAt: FIXTURE_NOW - 9 * DAY })
export const COUPON = task(7, '优惠券过期提醒', { updatedAt: FIXTURE_NOW - 12 * DAY, priority: 3 })
export const BY_TIME = task(16, '按下单时间导出订单', {
  parentId: EXPORT.id,
  description: '运营要按下单时间范围导出订单 CSV；接口分页返回，字段按运营给的表。',
  createdAt: FIXTURE_NOW - 60 * MINUTE,
  updatedAt: FIXTURE_NOW - 5 * MINUTE
})

export const SHOP_TASKS = [
  EXPORT,
  EXPORT_ASYNC,
  EXPORT_BUTTON,
  HOME_JANK,
  PAY_RETRY,
  COUPON,
  BY_TIME
]

export const WORKTREE = 'repo-shop::/feat-order-export'
export const PANE = 'tab-1:11111111-1111-4111-8111-111111111111'
export const CHAT_SESSION = 'chat-11111111'

export const SHOP_WORKTREE: Worktree = {
  id: WORKTREE,
  repoId: 'repo-shop',
  path: '/work/shop/feat-order-export',
  head: 'abc123',
  branch: 'feat/order-export',
  isBare: false,
  isMainWorktree: false,
  displayName: 'feat/order-export',
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: FIXTURE_NOW
}

export const NEW_DRAFT: NewTaskDraft = {
  kind: 'new',
  task: {
    title: '按下单时间导出订单',
    description: '运营要按下单时间范围导出订单 CSV；接口分页返回，字段按运营给的表。',
    statusId: 'doing'
  },
  projectId: 'shop',
  parentId: EXPORT.id,
  reason:
    '对话在给导出接口加「按下单时间」筛选，属于「订单导出」。它下面已有的两个任务在做异步生成和按钮样式，目标不同，所以建议新建。'
}

export const NEW_PROJECT_DRAFT: NewTaskDraft = {
  ...NEW_DRAFT,
  task: { ...NEW_DRAFT.task, statusId: undefined },
  projectId: null,
  newProject: { name: 'shop-admin', prefix: 'ADM', repoId: 'github:acme/shop-admin' },
  parentId: null,
  reason: ''
}

export const EXISTING_DRAFT: RecommendationDraft = {
  kind: 'existing',
  taskId: EXPORT_ASYNC.id,
  reason: '这个会话从「导出文件改用异步生成」的会话 fork 而来，还没聊过别的事。',
  fallback: NEW_DRAFT
}

export const CHOOSE_DRAFT: RecommendationDraft = {
  kind: 'choose',
  candidateIds: [EXPORT_ASYNC.id, EXPORT.id, EXPORT_BUTTON.id],
  fallback: NEW_DRAFT,
  reason: '同一个分支上有几个导出相关的任务，对话没说清是哪一个。'
}

export function fixtureRow(
  extra: Partial<LocalTaskRecommendation> & Pick<LocalTaskRecommendation, 'state'>,
  chat = false
): LocalTaskRecommendation {
  return {
    id: chat ? 'rec-chat' : 'rec-1',
    session: chat
      ? { hostId: 'local', worktreeId: WORKTREE, surface: 'chat', sessionId: CHAT_SESSION }
      : { hostId: 'local', worktreeId: WORKTREE, surface: 'terminal', paneKey: PANE },
    origin: 'auto',
    draft: null,
    editedFields: [],
    failure: null,
    taskId: null,
    suggestion: null,
    updatedAt: FIXTURE_NOW - MINUTE,
    revision: 3,
    ...extra
  }
}

export function fixtureSessionLink(
  taskId: string,
  extra: Partial<LocalTaskSessionLink> = {}
): LocalTaskSessionLink {
  return {
    id: `session-${taskId}`,
    taskId,
    hostId: 'local',
    worktreeId: WORKTREE,
    instanceId: null,
    surface: 'terminal',
    tabId: 'tab-1',
    paneKey: PANE,
    sessionId: null,
    providerSession: null,
    agent: 'claude',
    linkedVia: 'recommend',
    openedAt: FIXTURE_NOW - 60 * MINUTE,
    ...extra
  }
}

/** One live library that offers recommendations, seeded the way a status and its reads would. */
export function seedRecommendationLibrary(
  options: {
    endpoint?: LocalTaskEndpointKey
    rows?: LocalTaskRecommendation[]
    links?: Partial<LocalTaskLinks>
    tasks?: LocalTask[]
    projects?: LocalTaskProject[]
    autoRecommend?: boolean
    reset?: boolean
  } = {}
): void {
  const endpoint = options.endpoint ?? 'local'
  if (options.reset !== false) {
    localTasksDomainStore.setState(localTasksDomainStore.getInitialState())
  }
  localTasksDomainStore.getState().openEndpoint(endpoint)
  const library = localTasksDomainStore.getState().writer(endpoint)
  library.setConnection('live')
  library.applyStatus({
    taskHost: true,
    state: 'ready',
    reason: null,
    revision: 1,
    taskHostId: `fixture-${endpoint}`,
    recommendations: true,
    autoRecommend: options.autoRecommend ?? true,
    projectCount: (options.projects ?? [SHOP]).length
  })
  library.applyProjects(options.projects ?? [SHOP])
  library.applyTasks(options.tasks ?? SHOP_TASKS)
  library.applyLinks({ workspaces: [], sessions: [], ...options.links })
  library.applyRecommendations(options.rows ?? [])
}
