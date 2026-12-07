import { AlertCircle, ChevronDown, MessageSquare } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { localTaskPageStore } from '@/local-tasks/local-task-page-store'
import { localTasksDomainStore } from '@/local-tasks/local-tasks-domain-store'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { LocalTaskList } from '../LocalTaskList'
import { LocalTaskProjectCreatorDialog } from '../LocalTaskProjectCreatorDialog'
import { LocalTaskSessionChip } from '../LocalTaskSessionChip'
import { LocalTaskSidebarTreeRow } from '../LocalTaskSidebarTreeRow'
import { LocalTaskUnlinkedSessionActions } from '../LocalTaskUnlinkedSessionActions'
import { LocalTaskUnprojectedReposHint } from '../LocalTaskUnprojectedReposHint'
import { LocalTaskWorkflowSettings } from '../settings/LocalTaskWorkflowSettings'
import { useLocalTaskListModel } from '../use-local-task-list-model'
import { LocalTaskRecommendationCard } from './LocalTaskRecommendationCard'
import { LocalTaskRecommendationChip } from './LocalTaskRecommendationChip'
import {
  BY_TIME,
  CHAT_SESSION,
  CHOOSE_DRAFT,
  EXISTING_DRAFT,
  FIXTURE_NOW,
  NEW_DRAFT,
  NEW_PROJECT_DRAFT,
  PANE,
  PAY_RETRY,
  SHOP,
  SHOP_WORKTREE,
  WORKTREE,
  fixtureRow,
  fixtureSessionLink,
  seedRecommendationLibrary
} from './session-recommendation-library-fixture'
import {
  FixtureChatPane,
  FixtureTerminalPane,
  ZhReady,
  clickButton,
  settleFixture
} from './session-recommendation-pane-fixture'
import type { SessionRecommendation } from './use-session-recommendation'

const CARD = '[data-radix-popper-content-wrapper] .flex-col'

const terminalChip = <LocalTaskSessionChip pane={{ worktreeId: WORKTREE, paneKey: PANE }} compact />

function openChip(): void {
  document.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.click()
}

const WORKTREES = { worktreesByRepo: { 'repo-shop': [SHOP_WORKTREE] } }

const ELSEWHERE = 'ssh:fixture-dev'

function pane(
  seed: () => void,
  options: { open?: boolean; click?: string; elsewhere?: boolean } = {}
) {
  return defineFixture({
    width: 900,
    store: options.elsewhere
      ? { worktreesByRepo: { 'repo-shop': [{ ...SHOP_WORKTREE, hostId: ELSEWHERE }] } }
      : WORKTREES,
    setup: seed,
    render: () => (
      <ZhReady>
        <FixtureTerminalPane chip={terminalChip} height={options.open ? 560 : 160} />
      </ZhReady>
    ),
    interact: async (frame) => {
      await settleFixture(frame)
      if (options.open) {
        openChip()
        await settleFixture(frame, CARD)
      }
      if (options.click) {
        clickButton(options.click)
        await settleFixture(frame)
      }
    }
  })
}

const row = fixtureRow

export const d1Analyzing = pane(() =>
  seedRecommendationLibrary({ rows: [row({ state: 'analyzing' })] })
)

export const d2Pending = pane(() =>
  seedRecommendationLibrary({ rows: [row({ state: 'pending', draft: NEW_DRAFT })] })
)

export const d3PendingCard = pane(
  () => seedRecommendationLibrary({ rows: [row({ state: 'pending', draft: NEW_DRAFT })] }),
  { open: true }
)

export const d3MoreOpen = pane(
  () => seedRecommendationLibrary({ rows: [row({ state: 'pending', draft: NEW_DRAFT })] }),
  { open: true, click: '更多：' }
)

export const d3Edited = pane(
  () =>
    seedRecommendationLibrary({
      rows: [
        row({
          state: 'pending',
          draft: { ...NEW_DRAFT, task: { ...NEW_DRAFT.task, title: '订单导出：按下单时间筛选' } },
          editedFields: ['title']
        })
      ]
    }),
  { open: true }
)

export const d4NewProject = pane(
  () => seedRecommendationLibrary({ rows: [row({ state: 'pending', draft: NEW_PROJECT_DRAFT })] }),
  { open: true }
)

export const d5Existing = pane(
  () => seedRecommendationLibrary({ rows: [row({ state: 'pending', draft: EXISTING_DRAFT })] }),
  { open: true }
)

export const d6Choose = pane(
  () => seedRecommendationLibrary({ rows: [row({ state: 'pending', draft: CHOOSE_DRAFT })] }),
  { open: true }
)

export const d7Search = pane(
  () => seedRecommendationLibrary({ rows: [row({ state: 'pending', draft: NEW_DRAFT })] }),
  { open: true, click: '改为挂到已有任务' }
)

export const d8Entry = pane(() => seedRecommendationLibrary({ rows: [row({ state: 'entry' })] }))

export const d9Failed = pane(
  () =>
    seedRecommendationLibrary({
      rows: [
        row({
          state: 'entry',
          failure: { code: 'timeout', message: 'timed out' }
        })
      ]
    }),
  { open: true }
)

const OFFLINE: SessionRecommendation = {
  endpoint: 'local',
  row: row({ state: 'pending', draft: NEW_DRAFT }),
  shown: true,
  writeReason: '开发机未连接',
  offline: true,
  libraryLabel: '开发机',
  session: row({ state: 'pending' }).session
}

export const d10Offline = defineFixture({
  width: 900,
  setup: () => seedRecommendationLibrary(),
  render: () => (
    <ZhReady>
      <FixtureTerminalPane
        height={560}
        chip={
          <LocalTaskRecommendationChip
            recommendation={OFFLINE}
            row={row({ state: 'pending', draft: NEW_DRAFT })}
            compact
          />
        }
      />
    </ZhReady>
  ),
  interact: async (frame) => {
    await settleFixture(frame)
    openChip()
    await settleFixture(frame, CARD)
  }
})

const linkedSeed =
  (suggestion: boolean, elsewhere = false) =>
  (): void =>
    seedRecommendationLibrary({
      rows: [
        row({
          state: 'linked',
          taskId: BY_TIME.id,
          ...(elsewhere
            ? { session: { ...row({ state: 'linked' }).session, hostId: ELSEWHERE } }
            : {}),
          suggestion: suggestion
            ? { title: '按下单时间和门店导出订单', description: '末尾加一句：支持按门店筛选。' }
            : null
        })
      ],
      links: {
        sessions: [fixtureSessionLink(BY_TIME.id, elsewhere ? { hostId: ELSEWHERE } : {})]
      }
    })

export const d11Linked = pane(linkedSeed(false), { open: true })

export const d11LinkedElsewhere = pane(linkedSeed(false, true), { open: true, elsewhere: true })

export const d12LinkedSuggestion = pane(linkedSeed(true), { open: true })

const PENDING = row({ state: 'pending', draft: NEW_DRAFT })

export const d13Conflict = defineFixture({
  width: 900,
  setup: () => seedRecommendationLibrary({ rows: [PENDING] }),
  render: () => (
    <ZhReady>
      <FixtureTerminalPane
        height={300}
        chip={
          <Popover open>
            <PopoverTrigger asChild>
              <span className="inline-flex h-5 items-center gap-1 rounded-full border border-dashed border-input bg-popover/95 px-1.5 text-2xs text-foreground shadow-xs">
                <AlertCircle className="size-3 text-status-warning" />
                已被关联
                <ChevronDown className="size-3 text-muted-foreground" />
              </span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-96">
              <div className="p-3">
                <LocalTaskRecommendationCard
                  recommendation={{ ...OFFLINE, writeReason: null, offline: false }}
                  row={PENDING}
                  conflict={{ linkedTaskId: PAY_RETRY.id }}
                  onConflict={() => {}}
                  onDone={() => {}}
                  onManual={() => {}}
                />
              </div>
            </PopoverContent>
          </Popover>
        }
      />
    </ZhReady>
  ),
  interact: (frame) => settleFixture(frame)
})

export const d14Chat = defineFixture({
  width: 900,
  setup: () =>
    seedRecommendationLibrary({ rows: [row({ state: 'pending', draft: NEW_DRAFT }, true)] }),
  render: () => (
    <ZhReady>
      <FixtureChatPane
        chip={
          <LocalTaskSessionChip
            pane={{ worktreeId: WORKTREE, paneKey: '', sessionId: CHAT_SESSION }}
          />
        }
      />
    </ZhReady>
  ),
  interact: (frame) => settleFixture(frame)
})

function QuietList(): React.JSX.Element {
  return <LocalTaskList model={useLocalTaskListModel()} />
}

const quiet = (open: boolean) =>
  defineFixture({
    width: 760,
    setup: () => {
      seedRecommendationLibrary()
      localTaskPageStore.setState(localTaskPageStore.getInitialState())
      if (open) {
        localTaskPageStore.getState().toggleGroupCollapsed('quiet')
      }
    },
    render: () => (
      <ZhReady>
        <div className="flex h-[580px] flex-col">
          <QuietList />
        </div>
      </ZhReady>
    ),
    interact: (frame) => settleFixture(frame)
  })

export const d15QuietCollapsed = quiet(false)

export const d15QuietOpen = quiet(true)

export const d16Settings = defineFixture({
  width: 720,
  setup: () => seedRecommendationLibrary(),
  render: () => (
    <ZhReady>
      <LocalTaskWorkflowSettings />
    </ZhReady>
  ),
  interact: (frame) => settleFixture(frame)
})

export const d16SettingsTwoLibraries = defineFixture({
  width: 720,
  setup: () => {
    seedRecommendationLibrary()
    seedRecommendationLibrary({ endpoint: 'runtime:fixture-dev', reset: false, projects: [] })
    localTasksDomainStore.getState().setEndpointContact('runtime:fixture-dev', false)
  },
  render: () => (
    <ZhReady>
      <LocalTaskWorkflowSettings />
    </ZhReady>
  ),
  interact: (frame) => settleFixture(frame)
})

const sidebar = (analyzing: boolean) =>
  defineFixture({
    width: 300,
    setup: () =>
      seedRecommendationLibrary({
        rows: analyzing ? [row({ state: 'analyzing' }, true)] : []
      }),
    render: () => (
      <ZhReady>
        <div role="tree" className="bg-sidebar py-1">
          <LocalTaskSidebarTreeRow
            node="session"
            depth={1}
            aria-label="chat"
            onActivate={() => {}}
            trailing={
              <LocalTaskUnlinkedSessionActions
                pane={{
                  hostId: 'local',
                  worktreeId: WORKTREE,
                  paneKey: '',
                  sessionId: CHAT_SESSION
                }}
                source={{
                  worktree: SHOP_WORKTREE,
                  paneKey: '',
                  sessionId: CHAT_SESSION,
                  agent: 'claude',
                  title: '按下单时间导出订单'
                }}
              />
            }
          >
            <span className="flex h-5 min-w-0 items-center gap-1.5">
              <MessageSquare className="size-3 shrink-0 text-muted-foreground" />
              <span className="shrink-0 text-xs text-sidebar-foreground">Claude</span>
              <span className="min-w-0 truncate text-2xs text-muted-foreground">
                · feat/order-export · 聊天
              </span>
            </span>
          </LocalTaskSidebarTreeRow>
        </div>
      </ZhReady>
    ),
    interact: async (frame) => {
      await settleFixture(frame)
      // Why focus: the row shows its actions on hover or focus, as in the sidebar.
      document.querySelector<HTMLElement>('[role="treeitem"]')?.focus()
      await settleFixture(frame)
    }
  })

export const sidebarGenerate = sidebar(false)

export const sidebarAnalyzing = sidebar(true)

const ORCA_PROJECTS = ['shop', 'shop-admin', 'warehouse', 'docs-site'].map((name) => ({
  id: `github:acme/${name}`,
  displayName: name,
  badgeColor: '#64748b',
  sourceRepoIds: [],
  createdAt: FIXTURE_NOW,
  updatedAt: FIXTURE_NOW
}))

export const projectCreator = defineFixture({
  width: 720,
  store: { projects: ORCA_PROJECTS },
  setup: () => seedRecommendationLibrary(),
  render: () => (
    <ZhReady>
      <LocalTaskProjectCreatorDialog open onOpenChange={() => {}} />
    </ZhReady>
  ),
  interact: (frame) => settleFixture(frame, '[role="dialog"]')
})

export const unprojectedHint = defineFixture({
  width: 760,
  store: { projects: ORCA_PROJECTS },
  setup: () => seedRecommendationLibrary({ projects: [SHOP] }),
  render: () => (
    <ZhReady>
      <LocalTaskUnprojectedReposHint />
    </ZhReady>
  ),
  interact: (frame) => settleFixture(frame)
})
