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
  buildLocalTaskRuleDraft,
  localTaskRuleDraftTitle
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-rule-draft'
import type { NewTaskDraft } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { readLocalTaskProjects } from '../local-task-project-store'
import { readLocalTasks } from '../local-task-store'
import {
  countLocalTaskRecommendationTurn,
  draftLocalTaskRecommendationsForOpenSessions,
  isLocalTaskDispatcherPane,
  isLocalTaskSessionLinked,
  needsLocalTaskRuleDraft,
  type LocalTaskRecommendationCountedSession
} from './local-task-recommendation-counting'
import type {
  LocalTaskRecommendationConversation,
  LocalTaskRecommendationPorts
} from './local-task-recommendation-ports'
import type { LocalTaskRecommendationRow } from './local-task-recommendation-rows'
import type { LocalTaskRecommendationRequest } from './local-task-recommendation-service'
import { adoptResumedLocalTaskRecommendation } from './local-task-recommendation-session-end'
import { noteLocalTaskChatReply } from './local-task-recommendation-chat-progress'
import { LocalTaskRecommendationSessionEnds } from './local-task-recommendation-session-ends'
import { LocalTaskRecommendationSourceMatcher } from './local-task-recommendation-source-matching'
import {
  LocalTaskRecommendationTerminalTurns,
  rememberRecent,
  type LocalTaskRecommendationSeenTurn
} from './local-task-recommendation-terminal-turns'

const LOG = '[local-tasks:recommend]'

type Deps = {
  db: LocalTasksDatabase
  service: Pick<LocalTasksService, 'autoRecommend' | 'getPreferences' | 'setPreference'>
  ports: LocalTaskRecommendationPorts
  now: () => number
  installationId: () => string | null
  analyze: (request: LocalTaskRecommendationRequest) => void
  sessionEnded: () => void
}

/**
 * Gives each of this host's agent sessions a draft from its first finished turn and starts the
 * one automatic analysis at the second (Fartown/orca#203). It listens only while the library
 * turns recommendation on, and follows that through the library's own commits.
 */
export class LocalTaskRecommendationMonitor {
  readonly sources: LocalTaskRecommendationSourceMatcher
  private readonly terminals: LocalTaskRecommendationTerminalTurns
  private readonly ends: LocalTaskRecommendationSessionEnds
  private stopWatching: (() => void) | null = null
  private stopCommits: (() => void) | null = null
  private readonly chatTurns = new Map<string, Set<string>>()
  // Why serial: a turn reads its workspace before it writes, and the next must see its row.
  private counting: Promise<void> = Promise.resolve()

  constructor(private readonly deps: Deps) {
    this.sources = new LocalTaskRecommendationSourceMatcher(deps)
    this.ends = new LocalTaskRecommendationSessionEnds({
      ...deps,
      watching: () => this.watching,
      // Why queued: a turn being counted for the pane must land before its row closes.
      queue: (work) => {
        this.counting = this.counting.then(work)
      }
    })
    this.terminals = new LocalTaskRecommendationTerminalTurns({
      ...deps,
      sources: this.sources,
      watching: () => this.watching,
      count: (session, turn) => this.count(session, turn)
    })
  }

  start(): () => void {
    this.stopCommits = this.deps.db.onCommit((commit) => {
      if (commit.scopes.includes('preferences')) {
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
      const on = this.deps.service.autoRecommend()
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
      ports.subscribeChatRecords(
        guard((ids) => {
          this.sources.onChatRecords(ids)
          this.ends.onChatRecords(ids)
          // Why queued: the turn that opens the row may still be counting.
          this.counting = this.counting.then(() => {
            for (const id of ids) {
              noteLocalTaskChatReply(this.deps.db, id, ports.chat(id)?.lastReply, this.deps.now())
            }
          })
        })
      ),
      ports.subscribePaneEnded(guard((paneKey) => this.ends.onPaneEnded(paneKey)))
    ]
    this.stopWatching = () => stops.forEach((stop) => stop())
    console.info(LOG, 'watching sessions')
    this.counting = this.counting.then(() => this.draftOpenSessions())
    this.ends.reconcile()
    // Why: sessions that ended while Orca was not running still get their summary.
    this.deps.sessionEnded()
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

  /** The session's own draft, read on this host; null when it has no workspace or project. */
  private async ruleDraft(worktreeId: string, title: string): Promise<NewTaskDraft | null> {
    const workspace = await this.deps.ports.workspace(worktreeId).catch(() => null)
    if (!workspace?.local) {
      return null
    }
    const { db } = this.deps
    return buildLocalTaskRuleDraft(title, {
      tasks: readLocalTasks(db),
      projects: readLocalTaskProjects(db),
      orcaProject: workspace.orcaProject
    })
  }

  private async draftOpenSessions(): Promise<void> {
    const { db, ports, service } = this.deps
    try {
      if (db.readOnly || !this.watching) {
        return
      }
      const sessions = await Promise.all(
        ports.hookSessionsNow().map(async (session) => {
          const counted: LocalTaskRecommendationCountedSession = { ...session, surface: 'terminal' }
          const title = localTaskRuleDraftTitle(null, null, session.agent)
          const rule =
            ports.isOrchestrationWorker(session.paneKey) ||
            isLocalTaskDispatcherPane(db, session.paneKey) ||
            !needsLocalTaskRuleDraft(db, counted)
              ? null
              : await this.ruleDraft(session.worktreeId, title)
          return { ...counted, title, rule }
        })
      )
      const now = this.deps.now()
      const drafted = draftLocalTaskRecommendationsForOpenSessions(
        db,
        sessions,
        this.deps.installationId(),
        now
      )
      if (this.since() === null) {
        service.setPreference(LOCAL_TASK_RECOMMEND_SINCE_PREFERENCE_KEY, String(now))
      }
      console.info(LOG, 'open sessions drafted', { drafted })
    } catch (error) {
      console.error(LOG, 'drafting open sessions failed', error)
    }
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
    this.sources.matchChatContinuation(chat)
    const since = this.since()
    void this.count(
      session,
      {
        preexisting: since !== null && chat.createdAt < since,
        firstPrompt: chat.lastPrompt,
        prompt: chat.lastPrompt,
        reply: chat.lastReply ?? null
      },
      chat.title
    )
  }

  private count(
    session: LocalTaskRecommendationCountedSession,
    turn: LocalTaskRecommendationSeenTurn,
    sessionTitle: string | null = null
  ): Promise<void> {
    this.counting = this.counting.then(async () => {
      try {
        const { db } = this.deps
        if (db.readOnly) {
          return
        }
        if (turn.resumedFrom) {
          adoptResumedLocalTaskRecommendation(db, session, turn.resumedFrom, this.deps.now())
        }
        const first = needsLocalTaskRuleDraft(db, session)
        const rule = first
          ? await this.ruleDraft(
              session.worktreeId,
              localTaskRuleDraftTitle(sessionTitle, turn.firstPrompt, session.agent)
            )
          : null
        // Why only then: reading git on every turn end is not worth a branch that rarely moves.
        const branch = first
          ? await this.deps.ports.branch(session.worktreeId).catch(() => null)
          : undefined
        const request = countLocalTaskRecommendationTurn(
          db,
          session,
          {
            preexisting: turn.preexisting,
            // Why the rule's own title on a first row: a terminal has no name the host can read.
            title: sessionTitle ?? rule?.task.title ?? null,
            rule,
            prompt: turn.prompt,
            reply: turn.reply,
            place: { branch, cwd: turn.cwd, transcriptPath: turn.transcriptPath }
          },
          this.deps.now()
        )
        if (request) {
          this.deps.analyze(request)
        }
      } catch (error) {
        console.error(LOG, 'counting a turn failed', error)
      }
    })
    return this.counting
  }
}
