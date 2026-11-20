import type { AiVaultSession } from '../../../../src/shared/ai-vault-types'
import { MOBILE_AI_VAULT_CAPABILITY } from '../../agent-history/agent-history-capability'
import { agentHistorySessionScan } from '../../agent-history/mobile-agent-history-operations'
import { createLocalTasksApi } from '../../local-tasks/local-tasks-api'
import { hostAdvertisesLocalTasks } from '../../local-tasks/local-tasks-access'
import { taskRuntimeStatusRead } from '../../tasks/mobile-task-runtime-operations'
import { createHostConnectRefetchGate } from '../../transport/host-connect-refetch-gate'
import type { RpcClient } from '../../transport/rpc-client'
import type { ConnectionState } from '../../transport/types'
import { WorktreeCatalogSnapshotClient } from '../../worktree/worktree-catalog-snapshot-client'
import {
  historyWorkSessions,
  liveWorkSessions,
  withWorkSessionTasks,
  type WorkSession,
  type WorkSessionTaskLibrary
} from './work-session-model'

/** Same pace as home's workspace refresh; agent status notices can arrive many times a second. */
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
  }

  /** Read now, if the host is in contact; the list coming into view asks for this. */
  refresh(): void {
    if (this.client.getState() === 'connected') {
      void this.read()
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
      void this.read()
    }
  }

  private readSoon(): void {
    if (!this.inView() || this.trailing) {
      return
    }
    const wait = this.lastReadAt + REFRESH_MIN_INTERVAL_MS - Date.now()
    if (wait <= 0) {
      void this.read()
      return
    }
    this.trailing = setTimeout(() => {
      this.trailing = null
      if (this.inView() && this.client.getState() === 'connected') {
        void this.read()
      }
    }, wait)
  }

  private async read(): Promise<void> {
    const generation = ++this.generation
    this.lastReadAt = Date.now()
    const capabilities = await taskRuntimeStatusRead
      .requestSingleFlight(this.client, this.hostId)
      .then((reply) => taskRuntimeStatusRead.interpret(reply).capabilities ?? [])
      .catch((): string[] => [])
    const historyLimit = this.historyLimit
    const [worktrees, library, history] = await Promise.all([
      this.catalog.read(this.client, this.hostId).catch(() => null),
      hostAdvertisesLocalTasks(capabilities) ? this.readLibrary() : null,
      capabilities.includes(MOBILE_AI_VAULT_CAPABILITY) ? this.readHistory(historyLimit) : null
    ])
    if (generation !== this.generation || worktrees === null) {
      return
    }
    const now = Date.now()
    const live = liveWorkSessions(this.hostId, worktrees, now)
    const named = library ? withWorkSessionTasks(live, library) : live
    const closed = history ? historyWorkSessions(this.hostId, history, worktrees) : []
    this.publish({
      sessions: [...named, ...closed],
      historyMayHaveMore: history !== null && history.length >= historyLimit
    })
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
