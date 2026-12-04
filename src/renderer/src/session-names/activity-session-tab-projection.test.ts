import { expect, it } from 'vitest'
import { advanceActivityTabs } from '../components/activity/events/activity-tab-projection'
import { buildActivityTabContext } from '../components/activity/events/activity-event-builder-context'
import { getActivitySessionName } from './activity-session-name'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { AgentStatusEntry } from '../../../shared/agent-status/contracts/agent-status-types'

const tab: Tab = {
  id: 'agent-tab',
  entityId: 'agent-session',
  groupId: 'group',
  worktreeId: 'folder:docs',
  contentType: 'agent-session',
  label: 'Codex',
  customLabel: '容器别名',
  generatedLabel: '首个任务',
  color: null,
  sortOrder: 0,
  createdAt: 1,
  executionHostId: 'local',
  aiVaultTitle: {
    agent: 'codex',
    sessionId: 'A',
    title: '旧混合标题',
    providerName: { kind: 'named', title: '原生名', field: 'session_index.thread_name' }
  }
}
const entry: AgentStatusEntry = {
  paneKey: 'agent-tab:11111111-1111-4111-8111-111111111111',
  agentType: 'codex',
  state: 'working',
  prompt: '继续',
  updatedAt: 1,
  stateStartedAt: 1,
  stateHistory: [],
  providerSession: { key: 'session_id', id: 'A' }
}

it('agent-session projection preserves native, generated and container candidates separately', () => {
  const projected = advanceActivityTabs({ folder: [tab] }, null, null)
  const context = buildActivityTabContext({}, projected, new Map()).get(tab.id)!
  expect(context.tab).toMatchObject({
    title: 'Codex',
    generatedTitle: '首个任务',
    customTitle: '容器别名',
    aiVaultTitle: tab.aiVaultTitle
  })
  expect(getActivitySessionName(entry, context.tab, true)).toBe('原生名')
  const matchingHostName = new Map([
    [tab, { owner: 'local', sessionId: tab.entityId, savedName: '容器别名' }]
  ] as const)
  expect(buildActivityTabContext({}, projected, matchingHostName).get(tab.id)?.tab).toMatchObject({
    title: '容器别名',
    customTitle: '容器别名'
  })
  expect(buildActivityTabContext({}, projected, new Map()).get(tab.id)?.tab.title).toBe('Codex')
  expect(
    getActivitySessionName(
      { ...entry, providerSession: { key: 'session_id', id: 'B' } },
      context.tab,
      true
    )
  ).not.toBe('原生名')
})

it('an evidence-only rename invalidates projection while a focus-only update retains it', () => {
  const renamedSlot: NonNullable<Tab['aiVaultTitle']> = {
    ...tab.aiVaultTitle!,
    providerName: { kind: 'named', title: '新的原生名', field: 'session_index.thread_name' }
  }
  // Only terminal tabs are reused across focus-only writes; native chats keep their current objects.
  const terminal: Tab = { ...tab, contentType: 'terminal' }
  const previous = advanceActivityTabs({ folder: [terminal] }, null, null)
  const focusOnly = advanceActivityTabs(
    { folder: [{ ...terminal, lastFocusedAt: 100 }] },
    null,
    previous
  )
  expect(focusOnly).toBe(previous)
  const renamedTerminal = advanceActivityTabs(
    { folder: [{ ...terminal, aiVaultTitle: renamedSlot }] },
    null,
    previous
  )
  expect(renamedTerminal).not.toBe(previous)
  const rename = advanceActivityTabs(
    { folder: [{ ...tab, aiVaultTitle: renamedSlot }] },
    null,
    advanceActivityTabs({ folder: [tab] }, null, null)
  )
  expect(
    getActivitySessionName(
      entry,
      buildActivityTabContext({}, rename, new Map()).get(tab.id)!.tab,
      true
    )
  ).toBe('新的原生名')
})

it('only owned history seeds a stable prompt; newer or another session prompts cannot replace it', () => {
  const context = buildActivityTabContext({}, { folder: [tab] }, new Map()).get(tab.id)!
  const history = [
    {
      state: 'done' as const,
      prompt: '错误会话的提示词',
      startedAt: 1,
      sessionName: { agentType: 'codex', providerSession: { key: 'session_id' as const, id: 'B' } }
    },
    {
      state: 'done' as const,
      prompt: '会话A的最初任务',
      startedAt: 2,
      sessionName: { agentType: 'codex', providerSession: { key: 'session_id' as const, id: 'A' } }
    }
  ]
  expect(
    getActivitySessionName(
      { ...entry, stateStartedAt: 3, stateHistory: history, prompt: '后续详细任务' },
      { ...context.tab, aiVaultTitle: null },
      true
    )
  ).toBe('会话A的最初任务')
})

it('disabling renderer generation leaves scanner prompt evidence intact but never derives from a hook prompt', () => {
  const terminal = buildActivityTabContext({}, { folder: [tab] }, new Map()).get(tab.id)!.tab
  expect(
    getActivitySessionName(
      { ...entry, prompt: '只能由renderer派生的任务' },
      { ...terminal, aiVaultTitle: null },
      false
    )
  ).not.toContain('只能由renderer')
  expect(
    getActivitySessionName(
      entry,
      {
        ...terminal,
        aiVaultTitle: {
          agent: 'codex',
          sessionId: 'A',
          title: '文件中的首个任务',
          providerName: { kind: 'absent' },
          generatedTitle: '文件中的首个任务'
        }
      },
      false
    )
  ).toBe('文件中的首个任务')
})
