import { AGENT_READ_MAX_LIMIT } from '../../../shared/agent-conversations/agent-conversation-contracts'
import { isOrcaSessionId } from '../../../shared/agent-session/identity/orca-session-address'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { getProjectHostSetupForRepo } from '../../../shared/project/host-setup/project-host-setup-lookup'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { isLocalTaskHumanPrompt } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-turns'
import { isFolderWorkspaceInstanceId } from '../../../shared/worktree/id'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  getStructuredAgentSessionHost,
  onStructuredAgentSessionHostChanged
} from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { readAgentConversation } from '../../runtime/agent-conversations/agent-conversation-read'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../runtime/agent-session/launch/structured-agent-launch-support'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { LocalTaskHostRuntime } from '../local-task-host-session-binding'
import {
  cancelLocalTaskRecommendationGeneration,
  generateLocalTaskRecommendation
} from './local-task-recommendation-generate'
import type {
  LocalTaskRecommendationChat,
  LocalTaskRecommendationConversation,
  LocalTaskRecommendationPorts
} from './local-task-recommendation-ports'
import { readLocalTaskRequirementTitles } from './local-task-recommendation-requirements'
import {
  joinLocalTaskTranscriptOpening,
  localTaskTranscriptTurns,
  readLocalTaskTranscriptOpening
} from './local-task-recommendation-transcript-opening'

/** Follows the structured chat host across installs, re-subscribing to whichever is current. */
function followChatHost(subscribe: (host: StructuredAgentSessionHost) => () => void): () => void {
  let stop: (() => void) | null = null
  const attach = () => {
    stop?.()
    const host = getStructuredAgentSessionHost()
    stop = host ? subscribe(host) : null
  }
  const unwatch = onStructuredAgentSessionHostChanged(attach)
  attach()
  return () => {
    unwatch()
    stop?.()
  }
}

function isLocal(location: AgentSessionRecord['location']): boolean {
  return location.executionHostId === LOCAL_EXECUTION_HOST_ID && location.wslDistro === null
}

/** orcad hands over its whole runtime; a partial one (tests) runs no recommendations. */
export function canRecommendWithRuntime(
  runtime: LocalTaskHostRuntime
): runtime is OrcaRuntimeService {
  return (
    'resolveRuntimeFileTarget' in runtime &&
    'getRuntimeGitStatus' in runtime &&
    'readLocalSleepingAgentSessions' in runtime
  )
}

/** This process's hook status, chats, git and agents as the recommendation host reads them. */
const shortBranch = (ref: string | null | undefined): string | null =>
  ref?.replace(/^refs\/heads\//, '') || null

export function bindLocalTaskRecommendationPorts(
  runtime: OrcaRuntimeService,
  /** When this process has its terminals and their status back; a host that cannot tell omits it. */
  sessionsRestored?: Promise<void>
): LocalTaskRecommendationPorts {
  const records = () => getStructuredAgentSessionHost()?.deps.store ?? null
  const chat = (sessionId: string): LocalTaskRecommendationChat | null => {
    const store = records()
    const record = store?.getRecord(sessionId)
    if (!store || !record) {
      return null
    }
    return {
      sessionId,
      provider: record.provider,
      worktreeId: record.location.workspaceId,
      local: isLocal(record.location),
      createdAt: record.createdAt,
      forkedFromSessionId: record.forkedFrom?.sessionId ?? null,
      title: record.conversationName ?? null,
      lastPrompt: record.lastTurn?.prompt ?? null,
      lastReply: record.lastTurn?.state === 'settled' ? (record.lastTurn.reply ?? null) : null,
      background: store.isSessionInBackground(sessionId)
    }
  }
  const conversation = (
    turns: readonly { user: string; reply?: string }[]
  ): LocalTaskRecommendationConversation => ({
    userMessages: turns.map((turn) => turn.user).filter(isLocalTaskHumanPrompt),
    replies: turns.flatMap((turn) => (turn.reply?.trim() ? [turn.reply] : []))
  })
  const settings = () => runtime.requireStore().getSettings()
  return {
    subscribeHookStatus: (listener) => agentHookServer.subscribeEnrichedStatus(listener),
    hookSessionsNow: () =>
      agentHookServer.getStatusSnapshot().flatMap((row) =>
        row.connectionId === null &&
        !row.structuredHost &&
        // Why: a row kept only for its resume identity is a session that already exited.
        !row.providerSessionOnly &&
        row.providerSession?.id &&
        row.worktreeId
          ? [
              {
                paneKey: row.paneKey,
                worktreeId: row.worktreeId,
                providerSessionId: row.providerSession.id,
                agent: row.agentType ?? null
              }
            ]
          : []
      ),
    subscribePaneEnded: (listener) =>
      agentHookServer.subscribePaneStatusClear((clear) => {
        // Why: a program withdrawing its own status, or tmux losing sight of it, ends no session.
        if ('paneKey' in clear && !clear.programStatusRemoved && !clear.statusUnavailable) {
          listener(clear.paneKey)
        }
      }),
    paneSession: (paneKey) => {
      const rows = agentHookServer.getStatusSnapshotForPane(paneKey)
      if (rows.some((row) => !row.providerSessionOnly)) {
        return 'live'
      }
      return rows.length > 0 ? 'exited' : 'unknown'
    },
    ...(sessionsRestored ? { sessionsRestored } : {}),
    chatEnded: (sessionId) => {
      const store = records()
      if (!store) {
        return null
      }
      return store.getRecord(sessionId) === null || store.isSessionExplicitlyClosed(sessionId)
    },
    branch: async (worktreeId) =>
      shortBranch((await runtime.getRuntimeGitStatus(`id:${worktreeId}`)).branch),
    subscribeChatTurns: (listener) =>
      followChatHost((host) =>
        host.subscribeTurnCompletions({
          id: 'local-tasks-recommendation',
          emit: (event) => {
            if (event.type === 'completion') {
              const { scope, sessionId, turnId, outcome, quiet } = event.completion
              const local = scope.executionHostId === LOCAL_EXECUTION_HOST_ID && !scope.wslDistro
              listener({ sessionId, turnId, outcome, ...(quiet ? { quiet } : {}), local })
            }
          }
        })
      ),
    subscribeChatRecords: (listener) =>
      followChatHost((host) => host.deps.store.onRecordsChanged((ids) => listener(ids))),
    chat,
    readTerminalConversation: async (paneKey) => {
      const id = agentHookServer
        .getStatusSnapshotForPane(paneKey)
        .map((row) => row.orcaSessionId)
        .find((candidate) => candidate && isOrcaSessionId(candidate))
      if (!id || !isOrcaSessionId(id)) {
        return null
      }
      const read = await readAgentConversation(
        { runtime },
        { kind: 'terminal', orcaSessionId: id },
        { limit: AGENT_READ_MAX_LIMIT }
      )
      const newest = localTaskTranscriptTurns(
        read.entries.flatMap((entry) => (entry.kind === 'message' ? [entry] : []))
      )
      // Why: a long session's newest page starts mid-way; its goal is in the first turns.
      const opening = read.limited
        ? await readLocalTaskTranscriptOpening(runtime, id, AGENT_READ_MAX_LIMIT).catch(() => [])
        : []
      return conversation(joinLocalTaskTranscriptOpening(opening, newest))
    },
    readChatConversation: async (sessionId) => {
      const host = getStructuredAgentSessionHost()
      const outline = host ? await host.conversationOutline(sessionId) : null
      return outline
        ? conversation(
            outline.entries.map((entry) => ({ user: entry.preview, reply: entry.reply }))
          )
        : null
    },
    workspace: async (worktreeId) => {
      const target = await runtime.resolveRuntimeFileTarget(`id:${worktreeId}`)
      const store = runtime.requireStore()
      const repo = store.getRepo(target.worktree.repoId)
      const orcaProjectId =
        target.worktree.projectId ??
        (repo
          ? getProjectHostSetupForRepo(store.getProjectHostSetups?.() ?? [], repo).projectId
          : null)
      const name =
        store.getProjects?.().find((project) => project.id === orcaProjectId)?.displayName ??
        repo?.displayName ??
        target.worktree.displayName
      return {
        path: target.worktree.path,
        folder:
          (repo ? isFolderRepo(repo) : false) ||
          isFolderWorkspaceInstanceId(worktreeId) ||
          parseWorkspaceKey(worktreeId)?.type === 'folder',
        local: target.executionHostId === LOCAL_EXECUTION_HOST_ID,
        orcaProject: orcaProjectId ? { id: orcaProjectId, name } : null,
        pullRequest: target.worktree.linkedPR ? `#${target.worktree.linkedPR}` : null
      }
    },
    readWork: async (worktreeId) => {
      const selector = `id:${worktreeId}`
      const [status, history] = await Promise.all([
        runtime.getRuntimeGitStatus(selector),
        runtime.getRuntimeGitHistory(selector, { limit: 5 })
      ])
      return {
        branch: shortBranch(status.branch),
        files: status.entries.map((entry) => entry.path),
        commits: history.items.map((item) => item.subject)
      }
    },
    readRequirements: readLocalTaskRequirementTitles,
    isOrchestrationWorker: (paneKey) =>
      runtime.getAgentStatusOrchestrationContextForPaneKey(paneKey) !== undefined,
    generate: (input) =>
      generateLocalTaskRecommendation(input, {
        settings,
        chatRecord: (sessionId) => records()?.getRecord(sessionId) ?? null,
        resolveNamingEnvironment: (agent) =>
          resolveHostStructuredAgentLaunchEnvironment(agent, settings()),
        getAgentEnvResolvers: () => runtime.getCommitMessageAgentEnvironmentResolvers()
      }),
    cancelGeneration: cancelLocalTaskRecommendationGeneration
  }
}
