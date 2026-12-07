import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import {
  isLocalTaskHumanPrompt,
  judgeLocalTaskTerminalTurn,
  type LocalTaskRecommendationHookEvent,
  type LocalTaskTurnLedger
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-turns'
import type { LocalTasksDatabase } from '../local-tasks-database'
import {
  isLocalTaskDispatcherPane,
  isLocalTaskSessionLinked,
  type LocalTaskRecommendationCountedSession
} from './local-task-recommendation-counting'
import type {
  LocalTaskRecommendationConversation,
  LocalTaskRecommendationPorts
} from './local-task-recommendation-ports'
import type { LocalTaskRecommendationRow } from './local-task-recommendation-rows'
import type { LocalTaskRecommendationSourceMatcher } from './local-task-recommendation-source-matching'
import { findOpenLocalTaskRecommendation } from './local-task-recommendation-store'

const REMEMBERED = 500
const RECORDED_PROMPTS = 10
const RECORDED_REPLIES = 3

type TerminalSession = {
  resumedFrom: string | null
  resumed: boolean
  /** The first prompt this process saw the session run; a new session's transcript opens with it. */
  firstPrompt: string | null
} & LocalTaskRecommendationConversation

function promptKey(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 32)
}

/** Insertion-ordered memory that forgets its oldest entries, so a long-lived host stays small. */
export function rememberRecent<K, V>(map: Map<K, V>, key: K, value: V): V {
  map.delete(key)
  map.set(key, value)
  for (const oldest of map.keys()) {
    if (map.size <= REMEMBERED) {
      break
    }
    map.delete(oldest)
  }
  return value
}

type Deps = {
  db: LocalTasksDatabase
  ports: LocalTaskRecommendationPorts
  sources: LocalTaskRecommendationSourceMatcher
  installationId: () => string | null
  watching: () => boolean
  count: (
    session: LocalTaskRecommendationCountedSession,
    turn: LocalTaskRecommendationSeenTurn
  ) => Promise<void>
}

/** A finished turn as its surface saw it; the monitor reads the rest before counting it. */
export type LocalTaskRecommendationSeenTurn = {
  preexisting: boolean
  firstPrompt: string | null
  prompt: string | null
  reply: string | null
  cwd?: string | null
  transcriptPath?: string | null
  /** The agent session this pane was launched to resume, which may report under a new id. */
  resumedFrom?: string | null
}

/**
 * Terminal agents' turn ends, per agent session (`providerSession.id`, so a `/clear` starts over).
 * Remembers what the status rows showed of each session, for agents with no transcript reader.
 */
export class LocalTaskRecommendationTerminalTurns {
  private readonly ledgers = new Map<string, LocalTaskTurnLedger>()
  private readonly sessions = new Map<string, TerminalSession>()
  /** Pane → the agent session Orca launched it to resume. */
  private readonly resumedPanes = new Map<string, string>()
  private counting: Promise<void> = Promise.resolve()

  constructor(private readonly deps: Deps) {}

  recorded(row: LocalTaskRecommendationRow): LocalTaskRecommendationConversation | undefined {
    return row.providerSessionId ? this.sessions.get(row.providerSessionId) : undefined
  }

  onHook(event: LocalTaskRecommendationHookEvent): void {
    const id = event.providerSession?.id
    if (event.connectionId !== null || !id || !event.worktreeId) {
      return
    }
    // Why: Orca seeds a resumed session's identity at launch, before its first turn.
    if (event.providerSessionOnly === true && event.observation?.origin === 'launch') {
      this.resumedPanes.set(event.paneKey, id)
      return
    }
    const live =
      !event.isReplay &&
      !event.restoredUnconfirmed &&
      !event.structuredHost &&
      !event.providerSessionOnly &&
      !event.toolAgentId
    // Why on every live event: a resumed session this process already knows would leave it set.
    const resumedFrom = live ? this.resumedPanes.get(event.paneKey) : undefined
    const resumedHere = live && this.resumedPanes.delete(event.paneKey)
    let session = this.sessions.get(id)
    if (!session && live) {
      const matched = this.deps.sources.matchTerminal(event, id)
      session = {
        resumed: !matched && resumedHere,
        resumedFrom: resumedFrom ?? null,
        firstPrompt: null,
        userMessages: [],
        replies: []
      }
      rememberRecent(this.sessions, id, session)
    }
    const prompt = event.payload.prompt
    if (session && live && session.firstPrompt === null && prompt.trim()) {
      session.firstPrompt = isLocalTaskHumanPrompt(prompt) ? prompt : null
    }
    const judged = judgeLocalTaskTerminalTurn(
      event,
      this.ledgers.get(id) ?? this.rowLedger(event, id)
    )
    if (judged.kind !== 'turn' || !session) {
      return
    }
    rememberRecent(this.ledgers, id, judged.ledger)
    if (isLocalTaskHumanPrompt(event.payload.prompt)) {
      session.userMessages = [...session.userMessages, event.payload.prompt].slice(
        -RECORDED_PROMPTS
      )
    }
    const reply = event.payload.lastAssistantMessage
    session.replies = reply ? [...session.replies, reply].slice(-RECORDED_REPLIES) : session.replies
    if (!judged.counts) {
      return
    }
    const counted: LocalTaskRecommendationCountedSession = {
      worktreeId: event.worktreeId,
      surface: 'terminal',
      paneKey: event.paneKey,
      providerSessionId: id,
      agent: event.payload.agentType ?? null
    }
    const { firstPrompt, resumed, resumedFrom: from } = session
    const said = {
      prompt: event.payload.prompt,
      reply: reply ?? null,
      cwd: event.providerSession?.cwd ?? null,
      transcriptPath: event.providerSession?.transcriptPath ?? null,
      resumedFrom: from
    }
    // Why serial: the first turn may read the transcript, and the next must see its row.
    this.counting = this.counting.then(() => this.count(counted, firstPrompt, resumed, said))
  }

  /** After a restart nothing is in memory; a row's last write bounds the turns it counted. */
  private rowLedger(event: LocalTaskRecommendationHookEvent, id: string) {
    if (event.payload.state !== 'done' || event.turnEndDisposition !== 'identified') {
      return undefined
    }
    const row = findOpenLocalTaskRecommendation(this.deps.db, {
      hostId: LOCAL_EXECUTION_HOST_ID,
      paneKey: event.paneKey
    })
    return row?.providerSessionId === id ? { turnEndedAt: row.updatedAt } : undefined
  }

  private async count(
    session: LocalTaskRecommendationCountedSession,
    firstPrompt: string | null,
    resumed: boolean,
    said: Pick<
      LocalTaskRecommendationSeenTurn,
      'prompt' | 'reply' | 'cwd' | 'transcriptPath' | 'resumedFrom'
    >
  ): Promise<void> {
    try {
      const { db, ports } = this.deps
      const paneKey = session.paneKey ?? ''
      if (
        !this.deps.watching() ||
        ports.isOrchestrationWorker(paneKey) ||
        isLocalTaskDispatcherPane(db, paneKey) ||
        isLocalTaskSessionLinked(db, session, this.deps.installationId())
      ) {
        return
      }
      const open = findOpenLocalTaskRecommendation(db, { hostId: LOCAL_EXECUTION_HOST_ID, paneKey })
      let preexisting = resumed
      if (!preexisting && firstPrompt && open?.providerSessionId !== session.providerSessionId) {
        // Why: a resumed old session looks new to the status table, but its transcript opens with
        // a prompt this process never saw.
        const read = await ports.readTerminalConversation(paneKey).catch(() => null)
        const opening = read?.userMessages[0]
        preexisting = opening !== undefined && promptKey(opening) !== promptKey(firstPrompt)
      }
      await this.deps.count(session, { preexisting, firstPrompt, ...said })
    } catch (error) {
      console.error('[local-tasks:recommend]', 'counting a terminal turn failed', error)
    }
  }
}
