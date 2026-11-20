import { AppState } from 'react-native'
import type { AiVaultSession } from '../../../../src/shared/ai-vault-types'
import type { ExecutionHostId } from '../../../../src/shared/execution-host'
import { MOBILE_RELAY_HOST_WORKTREE_DELTAS_RUNTIME_CAPABILITY } from '../../../../src/shared/mobile-desktop-relay-contract'
import type { MobileRelayHost } from '../../../../src/shared/mobile-relay-hosts-contract'
import { ORCA_SIDEBAR_INPUTS_IS_MAIN } from '../../../../src/shared/sidebar-inputs-switch'
import { MOBILE_AI_VAULT_CAPABILITY } from '../../agent-history/agent-history-capability'
import { agentHistorySessionScan } from '../../agent-history/mobile-agent-history-operations'
import { createLocalTasksApi } from '../../local-tasks/local-tasks-api'
import { hostAdvertisesLocalTasks } from '../../local-tasks/local-tasks-access'
import { taskRuntimeStatusRead } from '../../tasks/mobile-task-runtime-operations'
import { relaysToServers } from '../../transport/execution-host-scoped-rpc-client'
import { createHostConnectRefetchGate } from '../../transport/host-connect-refetch-gate'
import type { RpcClient } from '../../transport/rpc-client'
import type { ConnectionState } from '../../transport/types'
import { relayHostsFeed } from '../../worktree/relay-hosts-feed'
import { ServerRowSnapshots } from '../../worktree/server-workspaces'
import { WorktreeCatalogSnapshotClient } from '../../worktree/worktree-catalog-snapshot-client'
import {
  historyWorkSessions,
  liveWorkSessions,
  withWorkSessionTasks,
  type WorkSession,
  type WorkSessionTaskLibrary
} from './work-session-model'

/**
 * Same pace as home's workspace refresh; agent status notices can arrive many times a second.
 * Shipped desktops send no notice when an agent's state changes (the sidebar feed is off there),
 * so, as the host screen does, the list in view re-reads a host in contact at this pace.
 */
const REFRESH_MIN_INTERVAL_MS = 3000
export const WORK_SESSION_HISTORY_PAGE = 60
const HISTORY_LIMIT_MAX = 2000
const CHANGE_EVENTS: ReadonlySet<string> = new Set([
  'sidebarInputsChanged',
  'worktreesChanged',
  'reposChanged'
])

export type WorkSessionHostReading = {
  sessions: WorkSession[]
  /** The host returned as many history rows as asked; a larger read may find older ones. */
  historyMayHaveMore: boolean
}

function isChangeNotice(payload: unknown): boolean {
  return (
    payload !== null &&
    typeof payload === 'object' &&
    'type' in payload &&
    typeof payload.type === 'string' &&
    CHANGE_EVENTS.has(payload.type)
  )
}

/**
 * Reads one paired host's sessions: its open panes (`worktree.ps`), the task each belongs to
 * (local task links), and its closed history (`aiVault.listSessions`). It reads only while the
 * host is connected: once on each connect, then on the host's change notices while the list is in
 * view. Reconnecting belongs to the shared transport; a lost host is never read or retried here.
 */
export class WorkSessionHostReader {
  private readonly catalog = new WorktreeCatalogSnapshotClient()
  private readonly refetchGate = createHostConnectRefetchGate()
  private unsubscribeState: (() => void) | null = null
  private unsubscribeEvents: (() => void) | null = null
  private trailing: ReturnType<typeof setTimeout> | null = null
  private lastReadAt = 0
  private historyLimit = WORK_SESSION_HISTORY_PAGE
  private history: AiVaultSession[] | null = null
  private serverRows: ServerRowSnapshots | null = null
  /** Each relayed server's last sessions, kept (greyed) while the desktop cannot reach it. */
  private servers = new Map<ExecutionHostId, WorkSession[]>()
  private poll: ReturnType<typeof setTimeout> | null = null
  private generation = 0

  constructor(
    readonly hostId: string,
    readonly client: RpcClient,
    private readonly inView: () => boolean,
    private readonly publish: (reading: WorkSessionHostReading) => void
  ) {}

  start(): void {
    this.onState(this.client.getState())
    this.unsubscribeState = this.client.onStateChange((state) => this.onState(state))
  }

  stop(): void {
    this.generation += 1
    this.unsubscribeState?.()
    this.unsubscribeEvents?.()
    this.unsubscribeEvents = null
    if (this.trailing) {
      clearTimeout(this.trailing)
      this.trailing = null
    }
    this.stopPoll()
  }

  /** Read now, if the host is in contact; the list coming into view asks for this. */
  refresh(): void {
    if (this.client.getState() === 'connected') {
      void this.read({ history: true })
    }
  }

  /** Ask the host for a longer history, if its last answer filled the request. */
  loadMoreHistory(): void {
    if (this.historyLimit >= HISTORY_LIMIT_MAX) {
      return
    }
    this.historyLimit = Math.min(HISTORY_LIMIT_MAX, this.historyLimit + WORK_SESSION_HISTORY_PAGE)
    this.refresh()
  }

  private onState(state: ConnectionState): void {
    const reconnected = this.refetchGate.observe(state)
    if (state !== 'connected') {
      this.unsubscribeEvents?.()
      this.unsubscribeEvents = null
      this.stopPoll()
      return
    }
    this.unsubscribeEvents ??= this.client.subscribe(
      'runtime.clientEvents.subscribe',
      null,
      (p) => {
        if (isChangeNotice(p)) {
          this.readSoon()
        }
      }
    )
    if (reconnected) {
      void this.read({ history: true })
    }
  }

  private stopPoll(): void {
    if (this.poll) {
      clearTimeout(this.poll)
      this.poll = null
    }
  }

  /** The next live read, only while the list is in view, the app in front and the host in contact. */
  private schedulePoll(): void {
    this.stopPoll()
    if (ORCA_SIDEBAR_INPUTS_IS_MAIN || !this.livePollWanted()) {
      return
    }
    this.poll = setTimeout(() => {
      this.poll = null
      if (this.livePollWanted()) {
        void this.read({ history: false })
      }
    }, REFRESH_MIN_INTERVAL_MS)
  }

  private livePollWanted(): boolean {
    return (
      this.inView() && AppState.currentState === 'active' && this.client.getState() === 'connected'
    )
  }

  private readSoon(): void {
    if (!this.inView() || this.trailing) {
      return
    }
    const wait = this.lastReadAt + REFRESH_MIN_INTERVAL_MS - Date.now()
    if (wait <= 0) {
      void this.read({ history: true })
      return
    }
    this.trailing = setTimeout(() => {
      this.trailing = null
      if (this.inView() && this.client.getState() === 'connected') {
        void this.read({ history: true })
      }
    }, wait)
  }

  /** The live panes always; the closed history only when asked (a poll keeps the last one). */
  private async read(options: { history: boolean }): Promise<void> {
    const generation = ++this.generation
    this.lastReadAt = Date.now()
    this.stopPoll()
    const capabilities = await taskRuntimeStatusRead
      .requestSingleFlight(this.client, this.hostId)
      .then((reply) => taskRuntimeStatusRead.interpret(reply).capabilities ?? [])
      .catch((): string[] => [])
    const historyLimit = this.historyLimit
    const readsHistory =
      capabilities.includes(MOBILE_AI_VAULT_CAPABILITY) &&
      (options.history || this.history === null)
    const [worktrees, library, history, servers] = await Promise.all([
      this.catalog.read(this.client, this.hostId).catch(() => null),
      hostAdvertisesLocalTasks(capabilities) ? this.readLibrary() : null,
      readsHistory ? this.readHistory(historyLimit) : this.history,
      this.readServers(capabilities)
    ])
    if (generation !== this.generation) {
      return
    }
    if (worktrees === null) {
      this.schedulePoll()
      return
    }
    if (readsHistory) {
      this.history = history
    }
    const now = Date.now()
    const live = [...liveWorkSessions(this.hostId, worktrees, now), ...servers]
    const named = library ? withWorkSessionTasks(live, library) : live
    const closed = history ? historyWorkSessions(this.hostId, history, worktrees) : []
    this.publish({
      sessions: [...named, ...closed],
      historyMayHaveMore: history !== null && history.length >= historyLimit
    })
    this.schedulePoll()
  }

  /**
   * Sessions on the servers this desktop relays the phone to: an SSH host's workspaces run there.
   * Only a server the desktop reaches now is read; one it lost keeps its last sessions, unreachable.
   */
  private async readServers(capabilities: readonly string[]): Promise<WorkSession[]> {
    if (!relaysToServers(this.client, capabilities)) {
      this.servers.clear()
      return []
    }
    const hosts = await relayHostsFeed(this.client)
      .read()
      .catch(() => null)
    if (hosts === null) {
      return [...this.servers.values()].flat()
    }
    const deltas = capabilities.includes(MOBILE_RELAY_HOST_WORKTREE_DELTAS_RUNTIME_CAPABILITY)
    if (this.serverRows?.deltas !== deltas) {
      this.serverRows = new ServerRowSnapshots(deltas)
    }
    const reachable = hosts.filter(serverReachable)
    const rows = await this.serverRows.read(this.client, reachable).catch(() => null)
    const now = Date.now()
    const next = new Map<ExecutionHostId, WorkSession[]>()
    for (const host of hosts) {
      const at = reachable.indexOf(host)
      const read = at === -1 ? null : (rows?.[at] ?? null)
      const server = { hostId: host.hostId, label: host.label, reachable: at !== -1 }
      next.set(
        host.hostId,
        read
          ? liveWorkSessions(this.hostId, read, now, server)
          : (this.servers.get(host.hostId) ?? []).map((session) => ({ ...session, server }))
      )
    }
    this.servers = next
    return [...next.values()].flat()
  }

  private async readLibrary(): Promise<WorkSessionTaskLibrary | null> {
    const api = createLocalTasksApi(this.client)
    try {
      const [links, tasks, snapshot] = await Promise.all([
        api.links(),
        api.tasks(),
        api.progress().catch(() => null)
      ])
      return { links, tasks, snapshot }
    } catch {
      // No library (or none readable) leaves every session unlinked; the list still shows them.
      return null
    }
  }

  private async readHistory(limit: number): Promise<AiVaultSession[] | null> {
    try {
      const reply = await agentHistorySessionScan.request(this.client, { limit })
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the reader checks the container; the rows are the host's own AiVaultSession records, read member-wise only through historyWorkSessions' optional reads.
      return agentHistorySessionScan.interpret(reply).sessions as AiVaultSession[]
    } catch {
      return null
    }
  }
}

function serverReachable(host: MobileRelayHost): boolean {
  return host.relay === 'ready' && (host.health === 'available' || host.health === 'local')
}
