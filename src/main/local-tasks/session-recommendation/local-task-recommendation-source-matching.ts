import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { LocalTaskRecommendationHookEvent } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-turns'
import type { LocalTasksDatabase } from '../local-tasks-database'
import { findSessionConflict } from '../local-task-link-rows'
import type {
  LocalTaskRecommendationChat,
  LocalTaskRecommendationPorts
} from './local-task-recommendation-ports'
import {
  rebindLocalTaskRecommendation,
  type LocalTaskRecommendationExpectedContinuation,
  type LocalTaskRecommendationRebindTarget
} from './local-task-recommendation-rebind'
import type { LocalTaskRecommendationExpectedSource } from './local-task-recommendation-service'
import { seedLocalTaskRecommendation } from './local-task-recommendation-sources'
import {
  findOpenLocalTaskRecommendation,
  transitionLocalTaskRecommendation
} from './local-task-recommendation-store'

const EXPECT_MS = 10 * 60 * 1000
const LOG = '[local-tasks:recommend]'

type Deps = {
  db: LocalTasksDatabase
  ports: LocalTaskRecommendationPorts
  now: () => number
  installationId: () => string | null
}

/**
 * Sessions that continue another one start as a pending recommendation of its task (section
 * 5.6.6): a terminal fork or handoff the client announced, matched to the next new session in that
 * workspace, and a chat fork, read from its record. Expectations live in memory only.
 */
export class LocalTaskRecommendationSourceMatcher {
  private expected: (LocalTaskRecommendationExpectedSource & { at: number })[] = []
  private readonly chatsSeen = new Set<string>()
  private continuations: (LocalTaskRecommendationExpectedContinuation & { at: number })[] = []

  constructor(private readonly deps: Deps) {}

  expect(source: LocalTaskRecommendationExpectedSource): void {
    if (source.hostId !== LOCAL_EXECUTION_HOST_ID) {
      console.info(LOG, 'source expectation for another host ignored', source.origin)
      return
    }
    this.expected.push({ ...source, at: this.deps.now() })
  }

  /** The next new session in that workspace takes the ended session's draft. */
  expectContinuation(continuation: LocalTaskRecommendationExpectedContinuation): void {
    if (continuation.hostId === LOCAL_EXECUTION_HOST_ID) {
      this.continuations.push({ ...continuation, at: this.deps.now() })
    }
  }

  /** True when a new session was expected to carry on an ended one and now holds its draft. */
  matchContinuation(target: LocalTaskRecommendationRebindTarget): boolean {
    const now = this.deps.now()
    this.continuations = this.continuations.filter((entry) => now - entry.at < EXPECT_MS)
    const index = this.continuations.findIndex(
      (entry) =>
        entry.worktreeId === target.worktreeId && (!entry.agent || entry.agent === target.agent)
    )
    const claim = {
      hostId: LOCAL_EXECUTION_HOST_ID,
      paneKey: target.paneKey ?? null,
      sessionId: target.sessionId ?? null
    }
    // Why left waiting: a session that already has its draft is not the one being opened.
    if (index === -1 || findOpenLocalTaskRecommendation(this.deps.db, claim)) {
      return false
    }
    const [continuation] = this.continuations.splice(index, 1)
    return rebindLocalTaskRecommendation(this.deps.db, continuation.recommendationId, target, now)
  }

  /** A chat opened in the last minutes may be the one a continuation waits for. */
  matchChatContinuation(chat: LocalTaskRecommendationChat): void {
    if (this.deps.now() - chat.createdAt < EXPECT_MS) {
      this.matchContinuation({
        worktreeId: chat.worktreeId,
        surface: 'chat',
        sessionId: chat.sessionId,
        providerSessionId: null,
        agent: chat.provider
      })
    }
  }

  clear(): void {
    this.continuations = []
    this.expected = []
    this.chatsSeen.clear()
  }

  /** True when `event` opened an expected session and it now has its source row. */
  matchTerminal(event: LocalTaskRecommendationHookEvent, providerSessionId: string): boolean {
    const now = this.deps.now()
    if (
      event.worktreeId &&
      this.matchContinuation({
        worktreeId: event.worktreeId,
        surface: 'terminal',
        paneKey: event.paneKey,
        providerSessionId,
        agent: event.payload.agentType ?? null
      })
    ) {
      return true
    }
    this.expected = this.expected.filter((source) => now - source.at < EXPECT_MS)
    const index = this.expected.findIndex(
      (source) =>
        source.worktreeId === event.worktreeId &&
        source.excludePaneKey !== event.paneKey &&
        (!source.agent || source.agent === event.payload.agentType)
    )
    if (index === -1 || !event.worktreeId) {
      return false
    }
    const [source] = this.expected.splice(index, 1)
    const { db } = this.deps
    const seeded = db.transaction(() => {
      const result = seedLocalTaskRecommendation(
        db,
        {
          session: {
            hostId: LOCAL_EXECUTION_HOST_ID,
            worktreeId: source.worktreeId,
            surface: 'terminal',
            paneKey: event.paneKey
          },
          sourceTaskId: source.sourceTaskId,
          origin: source.origin
        },
        now,
        this.deps.installationId()
      )
      const row = result.ok ? result.recommendation : null
      if (row) {
        transitionLocalTaskRecommendation(
          db,
          row.id,
          [row.state],
          row.state,
          { providerSessionId, agent: event.payload.agentType ?? null },
          now
        )
      }
      return result
    })
    console.info(LOG, 'source matched', source.origin, seeded.ok ? 'seeded' : seeded.code)
    return true
  }

  /** A new local chat forked from a linked chat is recommended the source chat's task. */
  onChatRecords(sessionIds: readonly string[]): void {
    const now = this.deps.now()
    for (const sessionId of sessionIds) {
      if (this.chatsSeen.has(sessionId)) {
        continue
      }
      const chat = this.deps.ports.chat(sessionId)
      if (!chat?.forkedFromSessionId || !chat.local) {
        continue
      }
      this.chatsSeen.add(sessionId)
      // Why recent only: a host reinstall reports old records, whose forks were settled long ago.
      if (now - chat.createdAt > EXPECT_MS) {
        continue
      }
      const claim = {
        hostId: LOCAL_EXECUTION_HOST_ID,
        paneKey: null,
        sessionId: chat.forkedFromSessionId
      }
      const link = findSessionConflict(this.deps.db, claim, null, this.deps.installationId())
      if (!link) {
        continue
      }
      const seeded = seedLocalTaskRecommendation(
        this.deps.db,
        {
          session: {
            hostId: LOCAL_EXECUTION_HOST_ID,
            worktreeId: chat.worktreeId,
            surface: 'chat',
            sessionId
          },
          sourceTaskId: link.taskId,
          origin: 'chat-fork'
        },
        now,
        this.deps.installationId()
      )
      console.info(LOG, 'chat fork', sessionId, seeded.ok ? 'seeded' : seeded.code)
    }
  }
}
