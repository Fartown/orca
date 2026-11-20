import { describe, expect, it } from 'vitest'
import type { AiVaultSession } from '../../../../src/shared/ai-vault-types'
import type { LocalTaskSessionLink } from '../../../../src/shared/local-tasks/local-task-link-types'
import type { RuntimeWorktreeAgentRow } from '../../../../src/shared/runtime-types'
import {
  historyWorkSessions,
  liveWorkSessions,
  sessionsInSegment,
  withHostContact,
  withWorkSessionTasks,
  workSessionDay
} from './work-session-model'

const NOW = Date.UTC(2026, 10, 20, 12)
const LEAF_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const LEAF_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function row(paneKey: string, state: RuntimeWorktreeAgentRow['state'], startedAgo: number) {
  return {
    paneKey,
    parentPaneKey: null,
    state,
    agentType: 'claude',
    prompt: 'first prompt',
    taskTitle: null,
    displayName: null,
    conversationName: `session ${paneKey}`,
    lastAssistantMessage: 'last words',
    toolName: null,
    toolInput: null,
    interrupted: false,
    stateStartedAt: NOW - startedAgo,
    updatedAt: NOW - 1000,
    hasLivePty: true
  } as RuntimeWorktreeAgentRow
}

function link(overrides: Partial<LocalTaskSessionLink>): LocalTaskSessionLink {
  return {
    id: 'link',
    taskId: 'task-1',
    hostId: 'local',
    worktreeId: 'wt',
    instanceId: null,
    surface: 'terminal',
    tabId: null,
    paneKey: null,
    sessionId: null,
    providerSession: null,
    agent: 'claude',
    linkedVia: 'start',
    openedAt: 0,
    ...overrides
  }
}

describe('live work sessions', () => {
  it('lists root panes and files each under running, attention or ended', () => {
    const sessions = liveWorkSessions(
      'host',
      [
        {
          worktreeId: 'wt',
          agents: [
            row(`tab1:${LEAF_A}`, 'working', 1000),
            row(`tab2:${LEAF_A}`, 'waiting', 2000),
            row(`tab3:${LEAF_A}`, 'done', 3000),
            { ...row(`tab3:${LEAF_B}`, 'working', 10), parentPaneKey: `tab3:${LEAF_A}` }
          ]
        }
      ],
      NOW
    )
    expect(sessions.map((s) => [s.paneKey, s.bucket])).toEqual([
      [`tab1:${LEAF_A}`, 'running'],
      [`tab2:${LEAF_A}`, 'attention'],
      [`tab3:${LEAF_A}`, 'ended']
    ])
    expect(sessions[0]).toMatchObject({ title: `session tab1:${LEAF_A}`, at: NOW - 1000 })
  })

  it('keeps a session whose host stopped reporting out of every segment but All', () => {
    const stale = { ...row(`tab1:${LEAF_A}`, 'working', 1000), updatedAt: NOW - 3_600_000 }
    const [session] = liveWorkSessions('host', [{ worktreeId: 'wt', agents: [stale] }], NOW)
    expect(session.bucket).toBeNull()
    expect(sessionsInSegment([session], 'all')).toHaveLength(1)
    expect(sessionsInSegment([session], 'running')).toHaveLength(0)
  })
})

describe('host contact', () => {
  it('files an out-of-contact host’s sessions under All only', () => {
    const sessions = [
      ...liveWorkSessions(
        'near',
        [{ worktreeId: 'wt', agents: [row(`tab1:${LEAF_A}`, 'waiting', 1)] }],
        NOW
      ),
      ...liveWorkSessions(
        'far',
        [{ worktreeId: 'wt', agents: [row(`tab2:${LEAF_A}`, 'waiting', 2)] }],
        NOW
      )
    ]
    const filed = withHostContact(sessions, (hostId) => hostId === 'near')
    expect(sessionsInSegment(filed, 'attention').map((s) => s.hostId)).toEqual(['near'])
    expect(sessionsInSegment(filed, 'all')).toHaveLength(2)
  })

  it('files a session on a server the desktop lost under All only, while the desktop is near', () => {
    const pane = `tab1:${LEAF_A}`
    const desktop = liveWorkSessions(
      'host',
      [{ worktreeId: 'wt', agents: [row(pane, 'working', 1)] }],
      NOW
    )
    const ssh = liveWorkSessions(
      'host',
      [{ worktreeId: 'remote-wt', agents: [row(pane, 'working', 2)] }],
      NOW,
      { hostId: 'runtime:ssh-box', label: 'ssh-box', reachable: false }
    )
    const filed = withHostContact([...desktop, ...ssh], () => true)
    // Same pane key on two machines stays two sessions.
    expect(new Set(filed.map((s) => s.key)).size).toBe(2)
    expect(sessionsInSegment(filed, 'running').map((s) => s.worktreeId)).toEqual(['wt'])
    expect(sessionsInSegment(filed, 'all')).toHaveLength(2)
  })
})

describe('session tasks', () => {
  const base = liveWorkSessions(
    'host',
    [
      {
        worktreeId: 'wt',
        agents: [row(`tab1:${LEAF_A}`, 'working', 1000), row(`tab2:${LEAF_A}`, 'done', 2000)]
      }
    ],
    NOW
  )
  const tasks = [
    { id: 'task-1', title: 'Fix SSH reconnect' },
    { id: 'task-2', title: 'Mobile tabs' }
  ]

  it('names the task by the pane key the library recorded', () => {
    const named = withWorkSessionTasks(base, {
      links: { workspaces: [], sessions: [link({ paneKey: `tab1:${LEAF_A}` })] },
      tasks,
      snapshot: null
    })
    expect(named[0].task).toEqual({ id: 'task-1', title: 'Fix SSH reconnect' })
    expect(named[1].task).toBeNull()
  })

  it('names an unclaimed link by its tab only while the tab holds one pane', () => {
    const twoPanes = [
      ...base,
      ...liveWorkSessions(
        'host',
        [{ worktreeId: 'wt', agents: [row(`tab2:${LEAF_B}`, 'done', 1)] }],
        NOW
      )
    ]
    const library = {
      links: {
        workspaces: [],
        sessions: [
          link({ id: 'l1', tabId: 'tab1', taskId: 'task-1' }),
          link({ id: 'l2', tabId: 'tab2', taskId: 'task-2' })
        ]
      },
      tasks,
      snapshot: null
    }
    const named = withWorkSessionTasks(twoPanes, library)
    expect(named.map((s) => s.task?.id ?? null)).toEqual(['task-1', null, null])
  })

  it('moves a linked session waiting on an answer into attention', () => {
    const named = withWorkSessionTasks(base, {
      links: { workspaces: [], sessions: [link({ id: 'l1', paneKey: `tab1:${LEAF_A}` })] },
      tasks,
      snapshot: {
        observedAt: NOW,
        sessions: [],
        items: [
          {
            key: 'k',
            taskId: 'task-1',
            taskSessionId: 'l1',
            kind: 'question',
            agent: 'claude',
            lastMessage: 'A or B?',
            since: NOW,
            replyable: false
          }
        ]
      }
    })
    expect(named[0]).toMatchObject({ attention: { kind: 'question' }, bucket: 'attention' })
  })

  it('ignores links that ran on another Orca', () => {
    const named = withWorkSessionTasks(base, {
      links: {
        workspaces: [],
        sessions: [
          link({
            paneKey: `tab1:${LEAF_A}`,
            executionOrigin: { installationId: 'other', hostId: 'local', hostLabel: 'other' }
          })
        ]
      },
      tasks,
      snapshot: null
    })
    expect(named[0].task).toBeNull()
  })
})

describe('history sessions', () => {
  function vault(id: string, filePath: string, updatedAt: string, cwd: string): AiVaultSession {
    return {
      id,
      cwd,
      title: `history ${id}`,
      filePath,
      updatedAt,
      modifiedAt: updatedAt,
      agent: 'codex',
      subagent: null,
      previewMessages: [
        { role: 'user', text: 'do it', timestamp: null },
        { role: 'assistant', text: 'done it', timestamp: null }
      ]
    } as unknown as AiVaultSession
  }

  it('lists closed sessions as ended, in their workspace, minus ones still open as panes', () => {
    const worktrees = [
      { worktreeId: 'repo-main', path: '/work/repo', agents: [] },
      {
        worktreeId: 'repo-feature',
        path: '/work/repo/.worktrees/feature',
        agents: [{ ...row(`tab1:${LEAF_A}`, 'working', 1), transcriptPath: '/t/open.jsonl' }]
      }
    ]
    const history = historyWorkSessions(
      'host',
      [
        vault('a', '/t/open.jsonl', '2026-11-20T10:00:00Z', '/work/repo'),
        vault('b', '/t/closed.jsonl', '2026-11-19T10:00:00Z', '/work/repo/.worktrees/feature/src')
      ],
      worktrees
    )
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({
      kind: 'history',
      bucket: 'ended',
      worktreeId: 'repo-feature',
      title: 'history b',
      message: 'done it',
      at: Date.parse('2026-11-19T10:00:00Z')
    })
  })
})

describe('ordering and days', () => {
  it('lists newest first across live and history sessions', () => {
    const live = liveWorkSessions(
      'host',
      [{ worktreeId: 'wt', agents: [row(`tab1:${LEAF_A}`, 'done', 5000)] }],
      NOW
    )
    const older = { ...live[0], key: 'old', at: NOW - 60_000 }
    expect(sessionsInSegment([older, live[0]], 'ended').map((s) => s.key)).toEqual([
      live[0].key,
      'old'
    ])
  })

  it('groups ended sessions by calendar day', () => {
    const midnight = new Date(NOW)
    midnight.setHours(0, 0, 0, 0)
    const today = midnight.getTime()
    const day = 86_400_000
    expect(workSessionDay(today + 1, NOW)).toBe('today')
    expect(workSessionDay(today - 1, NOW)).toBe('yesterday')
    expect(workSessionDay(today - 3 * day, NOW)).toBe('week')
    expect(workSessionDay(today - 10 * day, NOW)).toBe('earlier')
  })
})
