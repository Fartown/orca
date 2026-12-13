import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DescribedRelayHost } from '../runtime/mobile-desktop-relay/mobile-relay-host-descriptions'
import type { SessionStopNotice } from '../../shared/session-status-bot-wake/session-stop-notice-text'
import {
  startRemoteSessionStopSource,
  type RemoteSessionServers,
  type RemoteSessionStopSource
} from './remote-session-stop-source'
import { createSessionStopWatch } from './session-stop-watch'
import { unrefTimer } from './unref-timer'

type WatchCallbacks = Parameters<RemoteSessionServers['watchChanges']>[2]

function agent(paneKey: string, state: string, stateStartedAt: number) {
  return {
    paneKey,
    state,
    stateStartedAt,
    parentPaneKey: null,
    agentType: 'claude',
    prompt: 'do it',
    lastAssistantMessage: 'done it',
    orcaSessionId: '3f0c1c52-6f0e-4f8b-9a55-0c9a4f6f2f10'
  }
}

/** One paired server whose contact, listing and change notices the test drives. */
function pairedServer() {
  let health: DescribedRelayHost['health'] = 'available'
  let agents: ReturnType<typeof agent>[] = []
  let botAgents: Record<'home' | 'below', ReturnType<typeof agent>[]> = { home: [], below: [] }
  let statusListener: (() => void) | null = null
  let stream: { callbacks: WatchCallbacks; open: boolean } | null = null
  let calls = 0
  const servers: RemoteSessionServers = {
    describe: async () => [
      {
        hostId: 'runtime:env-1',
        environmentId: 'env-1',
        identity: { pairingRevision: 1, runtimeId: 'runtime-1' },
        label: 'build box',
        health,
        relay: 'ready',
        rowChanges: true
      }
    ],
    watchChanges: (_host, _expected, callbacks) => {
      const opened = { callbacks, open: true }
      stream = opened
      return { close: () => (opened.open = false), current: () => opened.open }
    },
    onStatusChanged: (listener) => {
      statusListener = () => listener()
      return () => (statusListener = null)
    },
    onCatalogChanged: () => () => {},
    call: async () => {
      calls += 1
      return {
        id: 'worktree.ps',
        ok: true,
        result: {
          worktrees: [
            { worktreeId: 'w1', displayName: 'main', repo: 'orca', agents },
            // As the server's own listing marks a bot's home and a workspace under it.
            {
              worktreeId: 'bot-home',
              displayName: 'Server Bot',
              bot: 'Server Bot',
              botHome: true,
              agents: botAgents.home
            },
            {
              worktreeId: 'w2',
              displayName: 'handed',
              repo: 'orca',
              bot: 'Server Bot',
              agents: botAgents.below
            }
          ]
        },
        _meta: { runtimeId: 'runtime-1' }
      }
    }
  }
  return {
    servers,
    calls: () => calls,
    list: (next: ReturnType<typeof agent>[]) => (agents = next),
    listBot: (next: typeof botAgents) => (botAgents = next),
    ready: () => stream?.callbacks.onChange({ catalog: true }),
    rowsChanged: () => stream?.callbacks.onRowsChanged?.(),
    loseContact: () => {
      health = 'disconnected'
      const lost = stream
      stream = null
      if (lost) {
        lost.open = false
        lost.callbacks.onClose()
      }
      statusListener?.()
    },
    regainContact: () => {
      health = 'available'
      statusListener?.()
    }
  }
}

function watching(servers: RemoteSessionServers) {
  const told: SessionStopNotice[] = []
  let source: RemoteSessionStopSource | null = null
  const watch = createSessionStopWatch<SessionStopNotice>({
    now: Date.now,
    setTimer: unrefTimer,
    settings: () => ({
      triggers: ['needs-input', 'turn-finished', 'errored'],
      attentionDelaySeconds: 10,
      finishedDelaySeconds: 20
    }),
    read: (stop) => source?.read(stop) ?? Promise.resolve(null),
    matured: (notice) => told.push(notice)
  })
  source = startRemoteSessionStopSource({
    hosts: servers,
    observe: watch.observe,
    pendingKeys: watch.pendingKeys,
    baseline: () => {}
  })
  return { told }
}

describe('sessions on a paired server', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('tells a stop seen while in contact, never one that was already there', async () => {
    const server = pairedServer()
    server.list([agent('old:1', 'done', 100)])
    const { told } = watching(server.servers)
    await vi.advanceTimersByTimeAsync(0)
    server.ready()
    await vi.advanceTimersByTimeAsync(60_000)
    // Stopped before this computer was listening: not news.
    expect(told).toEqual([])

    server.list([agent('old:1', 'done', 100), agent('new:1', 'working', 200)])
    server.rowsChanged()
    await vi.advanceTimersByTimeAsync(5_000)
    server.list([agent('old:1', 'done', 100), agent('new:1', 'done', 300)])
    server.rowsChanged()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(told).toHaveLength(1)
    expect(told[0]).toMatchObject({
      kind: 'turn-finished',
      stateStartedAt: 300,
      host: 'build box',
      environmentId: 'env-1',
      project: 'orca',
      workspace: 'main'
    })
  })

  it("never tells the owner's bot about that host's bots or the workspaces under them", async () => {
    const server = pairedServer()
    server.list([agent('mine:1', 'working', 100)])
    server.listBot({
      home: [agent('bot-chat:1', 'working', 100)],
      below: [agent('bot-agent:1', 'working', 100)]
    })
    const { told } = watching(server.servers)
    await vi.advanceTimersByTimeAsync(0)
    server.ready()
    await vi.advanceTimersByTimeAsync(5_000)

    // The server's bot answers twice, its handed workspace's agent finishes, and so does the owner's.
    server.listBot({
      home: [agent('bot-chat:1', 'done', 200)],
      below: [agent('bot-agent:1', 'done', 200)]
    })
    server.list([agent('mine:1', 'done', 200)])
    server.rowsChanged()
    await vi.advanceTimersByTimeAsync(60_000)
    server.listBot({ home: [agent('bot-chat:1', 'done', 300)], below: [] })
    server.rowsChanged()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(told.map((notice) => notice.paneKey)).toEqual(['runtime:env-1\nmine:1'])
  })

  it('sends nothing for a host that is out of contact when the delay ends, nor on its return', async () => {
    const server = pairedServer()
    server.list([agent('pane:1', 'working', 100)])
    const { told } = watching(server.servers)
    await vi.advanceTimersByTimeAsync(0)
    server.ready()
    await vi.advanceTimersByTimeAsync(5_000)
    server.list([agent('pane:1', 'blocked', 200)])
    server.rowsChanged()
    await vi.advanceTimersByTimeAsync(5_000)

    server.loseContact()
    const readsBefore = server.calls()
    await vi.advanceTimersByTimeAsync(60_000)
    // Out of contact: the host is not read and its last known state is not sent.
    expect(server.calls()).toBe(readsBefore)
    expect(told).toEqual([])

    server.regainContact()
    await vi.advanceTimersByTimeAsync(0)
    server.ready()
    await vi.advanceTimersByTimeAsync(60_000)
    // The stay it comes back with is a baseline, not a new stop.
    expect(told).toEqual([])
  })
})
