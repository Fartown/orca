import type { LocalTaskRecommendationFailureCode } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-output'
import type { LocalTaskRecommendAgent } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-preferences'
import type {
  LocalTaskRecommendationChatTurn,
  LocalTaskRecommendationHookEvent
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-turns'

/** A terminal agent session the hook status table holds now. */
export type LocalTaskRecommendationHookSession = {
  paneKey: string
  worktreeId: string
  providerSessionId: string
  agent: string | null
}

/** A structured chat as the monitor and the analysis read it. */
export type LocalTaskRecommendationChat = {
  sessionId: string
  provider: string
  worktreeId: string
  /** Runs on this host's own filesystem, outside WSL. */
  local: boolean
  createdAt: number
  forkedFromSessionId: string | null
  title: string | null
  /** The newest turn's prompt preview. */
  lastPrompt: string | null
  lastReply?: string | null
  /** A bot or worker chat with no tab. */
  background: boolean
}

/** What was said, oldest first; replies are the agent's last words of each turn. */
export type LocalTaskRecommendationConversation = {
  userMessages: string[]
  replies: string[]
}

export type LocalTaskRecommendationWorkspace = {
  path: string
  /** A folder workspace has no git to read. */
  folder: boolean
  /** On this host's own filesystem; any other host analyzes its own sessions. */
  local: boolean
  orcaProject: { id: string; name: string } | null
  pullRequest: string | null
}

export type LocalTaskRecommendationWork = {
  branch: string | null
  files: string[]
  commits: string[]
}

export type LocalTaskRecommendationGeneration = {
  /** The recommendation id, which is also the generation lane. */
  id: string
  prompt: string
  cwd: string
  surface: 'terminal' | 'chat'
  /** The session's own agent: a terminal's agent type, or a chat's provider. */
  agent: string | null
  chatSessionId: string | null
  preference: LocalTaskRecommendAgent | null
}

export type LocalTaskRecommendationGenerated = {
  agent: string | null
  model: string | null
} & (
  | { ok: true; rawOutput: string }
  | { ok: false; code: LocalTaskRecommendationFailureCode | 'canceled' }
)

/**
 * The host capabilities the monitor and the analysis need, injected where the library starts
 * (desktop and orcad). Nothing behind them may load Electron: orcad runs the same code.
 */
export type LocalTaskRecommendationPorts = {
  /** Live hook status events; nothing is replayed to a late subscriber. */
  subscribeHookStatus(listener: (event: LocalTaskRecommendationHookEvent) => void): () => void
  hookSessionsNow(): readonly LocalTaskRecommendationHookSession[]
  /**
   * A pane's agent status was taken away: its tab closed, its agent exited, or its terminal died.
   * Not sent for a host out of contact, nor for a status a program only withdrew.
   */
  subscribePaneEnded(listener: (paneKey: string) => void): () => void
  /**
   * Whether a terminal pane still has an agent session: `exited` on evidence (only its resume
   * identity is kept), `unknown` when the status table holds nothing for it.
   */
  paneSession(paneKey: string): 'live' | 'exited' | 'unknown'
  /** Settles once this process has restored the terminals and status it had; absent, never. */
  sessionsRestored?: Promise<void>
  /** True once a chat was deleted or closed by a person; null while that cannot be told. */
  chatEnded(sessionId: string): boolean | null
  /** The workspace's branch now; null for a folder or a detached head. */
  branch(worktreeId: string): Promise<string | null>
  /** Chat turn completions on this host, followed across host reinstalls. */
  subscribeChatTurns(
    listener: (turn: LocalTaskRecommendationChatTurn & { local: boolean }) => void
  ): () => void
  /** Ids of chat records a commit wrote. */
  subscribeChatRecords(listener: (sessionIds: readonly string[]) => void): () => void
  chat(sessionId: string): LocalTaskRecommendationChat | null
  readTerminalConversation(paneKey: string): Promise<LocalTaskRecommendationConversation | null>
  readChatConversation(sessionId: string): Promise<LocalTaskRecommendationConversation | null>
  workspace(worktreeId: string): Promise<LocalTaskRecommendationWorkspace | null>
  readWork(worktreeId: string): Promise<LocalTaskRecommendationWork | null>
  /** Requirement titles from `docs/issue/<name>/journal.md` (task-leader layout). */
  readRequirements(workspacePath: string): Promise<string[]>
  /** A pane Orca's orchestration dispatched a worker into. */
  isOrchestrationWorker(paneKey: string): boolean
  generate(input: LocalTaskRecommendationGeneration): Promise<LocalTaskRecommendationGenerated>
  cancelGeneration(id: string, cwd: string): void
}
