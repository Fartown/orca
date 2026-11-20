import { describe, expect, it } from 'vitest'
import type { LocalTaskSessionLink } from '../../../src/shared/local-tasks/local-task-link-types'
import type { LocalTaskSessionView } from './local-task-progress-projection'
import { localTaskCardSessionRows, localTaskPaneRows } from './local-task-card-session-rows'

const PANE = 'tab1:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const GONE = 'tab2:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function view(id: string, taskId: string, paneKey: string, state: LocalTaskSessionView['state']) {
  const link: LocalTaskSessionLink = {
    id,
    taskId,
    hostId: 'local',
    worktreeId: 'wt',
    instanceId: null,
    surface: 'terminal',
    tabId: null,
    paneKey,
    sessionId: null,
    providerSession: null,
    agent: 'codex',
    linkedVia: 'start',
    openedAt: 1000
  }
  return { link, task: null, state, lastMessage: 'still typing…' } satisfies LocalTaskSessionView
}

const reply = {
  worktrees: [
    {
      worktreeId: 'wt',
      agents: [
        {
          paneKey: PANE,
          parentPaneKey: null,
          state: 'working',
          agentType: 'claude',
          prompt: 'first prompt',
          conversationName: 'Write the sessions tab',
          lastAssistantMessage: 'running the tests now',
          stateStartedAt: 5000,
          updatedAt: 6000
        },
        { paneKey: 'broken' }
      ]
    },
    { worktreeId: 'no-agents' }
  ]
}

describe('task card session rows', () => {
  it('reads every readable agent row of a worktree.ps answer by pane key', () => {
    const rows = localTaskPaneRows(reply)
    expect([...rows.keys()]).toEqual([PANE])
  })

  it('lists only the task’s own sessions, each by its name without the cut-off progress', () => {
    const rows = localTaskCardSessionRows(
      'task-1',
      [view('l1', 'task-1', PANE, 'working'), view('l2', 'child-task', PANE, 'working')],
      localTaskPaneRows(reply),
      9000
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      paneKey: PANE,
      conversationName: 'Write the sessions tab',
      lastAssistantMessage: null
    })
  })

  it('draws a session whose pane is gone from its link, as finished', () => {
    const [row] = localTaskCardSessionRows(
      'task-1',
      [view('l1', 'task-1', GONE, 'done')],
      localTaskPaneRows(reply),
      9000
    )
    expect(row).toMatchObject({
      paneKey: GONE,
      agentType: 'codex',
      state: 'done',
      lastAssistantMessage: null,
      updatedAt: 9000
    })
  })
})
