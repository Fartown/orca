import {
  LOCAL_TASK_RECOMMEND_SINCE_PREFERENCE_KEY,
  parseLocalTaskRecommendSince
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-preferences'
import {
  judgeLocalTaskChatTurn,
  type LocalTaskRecommendationChatTurn
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-turns'
import type { LocalTasksDatabase } from '../local-tasks-database'
import type { LocalTasksService } from '../local-tasks-service'
import {
  countLocalTaskRecommendationTurn,
  isLocalTaskSessionLinked,
  markLocalTaskRecommendationsPreexisting,
  type LocalTaskRecommendationCountedSession
} from './local-task-recommendation-counting'
import type {
  LocalTaskRecommendationConversation,
  LocalTaskRecommendationPorts
} from './local-task-recommendation-ports'
import type { LocalTaskRecommendationRow } from './local-task-recommendation-rows'
import type { LocalTaskRecommendationRequest } from './local-task-recommendation-service'
import { LocalTaskRecommendationSourceMatcher } from './local-task-recommendation-source-matching'
import {
  LocalTaskRecommendationTerminalTurns,
  rememberRecent
} from './local-task-recommendation-terminal-turns'

const LOG = '[local-tasks:recommend]'

type Deps = {
  db: LocalTasksDatabase
  service: Pick<
    LocalTasksService,
    'autoRecommend' | 'projectCount' | 'getPreferences' | 'setPreference'
  >
  ports: LocalTaskRecommendationPorts
  now: () => number
  installationId: () => string | null
  analyze: (request: LocalTaskRecommendationRequest) => void
}

/**
 * Counts this host's agent sessions' finished turns and starts the one automatic analysis at the
 * second (section 5.6.2). It listens only while the library turns recommendation on and has a
 * project, and follows both through the library's own commits.
 */
export class LocalTaskRecommendationMonitor {
  readonly sources: LocalTaskRecommendationSourceMatcher
  private readonly terminals: LocalTaskRecommendationTerminalTurns
  private stopWatching: (() => void) | null = null
  private stopCommits: (() => void) | null = null
  private readonly chatTurns = new Map<string, Set<string>>()

  constructor(private readonly deps: Deps) {
    this.sources = new LocalTaskRecommendationSourceMatcher(deps)
    this.terminals = new LocalTaskRecommendationTerminalTurns({
      ...deps,
      sources: this.sources,
      watching: () => this.watching,
      count: (session, preexisting) => this.count(session, preexisting)
    })
  }

  start(): () => void {
    this.stopCommits = this.deps.db.onCommit((commit) => {
      if (commit.scopes.includes('preferences') || commit.scopes.includes('projects')) {
        this.refresh()
      }
    })
    this.refresh()
    return () => {
      this.stopCommits?.()
      this.stopCommits = null
      this.unwatch()
    }
  }

  get watching(): boolean {
    return this.stopWatching !== null
  }

  /** What status rows showed of a terminal session, for an agent with no transcript reader. */
  recorded(row: LocalTaskRecommendationRow): LocalTaskRecommendationConversation | undefined {
    return this.terminals.recorded(row)
  }

  private refresh(): void {
    try {
      const on = this.deps.service.autoRecommend() && this.deps.service.projectCount() > 0
      if (on && !this.watching) {
        this.watch()
      } else if (!on && this.watching) {
        this.unwatch()
        console.info(LOG, 'stopped watching sessions')
      }
    } catch (error) {
      console.error(LOG, 'refreshing the session watch failed', error)
    }
  }

  private watch(): void {
    const { ports } = this.deps
    const guard =
      <T>(handle: (value: T) => void) =>
      (value: T) => {
        try {
          handle(value)
        } catch (error) {
          console.error(LOG, 'handling a session change failed', error)
        }
      }
    const stops = [
      ports.subscribeHookStatus(guard((event) => this.terminals.onHook(event))),
      ports.subscribeChatTurns(guard((turn) => this.onChatTurn(turn))),
      ports.subscribeChatRecords(guard((ids) => this.sources.onChatRecords(ids)))
    ]
    this.stopWatching = () => stops.forEach((stop) => stop())
    console.info(LOG, 'watching sessions')
    this.markPreexistingOnce()
  }

  private unwatch(): void {
    this.stopWatching?.()
    this.stopWatching = null
    this.sources.clear()
  }

  private since(): number | null {
    const key = LOCAL_TASK_RECOMMEND_SINCE_PREFERENCE_KEY
    return parseLocalTaskRecommendSince(this.deps.service.getPreferences([key]).values[key])
  }

  private markPreexistingOnce(): void {
    const { db, ports, service } = this.deps
    if (db.readOnly || this.since() !== null) {
      return
    }
    const now = this.deps.now()
    const sessions = ports
      .hookSessionsNow()
      .map((session): LocalTaskRecommendationCountedSession => ({
        ...session,
        surface: 'terminal'
      }))
    const marked = markLocalTaskRecommendationsPreexisting(
      db,
      sessions,
      this.deps.installationId(),
      now
    )
    service.setPreference(LOCAL_TASK_RECOMMEND_SINCE_PREFERENCE_KEY, String(now))
    console.info(LOG, 'first watch: open sessions marked preexisting', { marked })
  }

  private onChatTurn(turn: LocalTaskRecommendationChatTurn & { local: boolean }): void {
    const chat = turn.local ? this.deps.ports.chat(turn.sessionId) : null
    if (!chat?.local || chat.background) {
      return
    }
    const judged = judgeLocalTaskChatTurn(turn, this.chatTurns.get(turn.sessionId), chat.lastPrompt)
    if (judged.kind !== 'turn') {
      return
    }
    const seen = this.chatTurns.get(turn.sessionId) ?? new Set<string>()
    rememberRecent(this.chatTurns, turn.sessionId, seen).add(turn.turnId)
    const session: LocalTaskRecommendationCountedSession = {
      worktreeId: chat.worktreeId,
      surface: 'chat',
      sessionId: chat.sessionId,
      providerSessionId: null,
      agent: chat.provider
    }
    if (
      !judged.counts ||
      isLocalTaskSessionLinked(this.deps.db, session, this.deps.installationId())
    ) {
      return
    }
    const since = this.since()
    this.count(session, since !== null && chat.createdAt < since)
  }

  private count(session: LocalTaskRecommendationCountedSession, preexisting: boolean): void {
    if (this.deps.db.readOnly) {
      return
    }
    const request = countLocalTaskRecommendationTurn(
      this.deps.db,
      session,
      preexisting,
      this.deps.now()
    )
    if (request) {
      this.deps.analyze(request)
    }
  }
}
