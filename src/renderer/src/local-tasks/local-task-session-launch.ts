import { localTaskWorkflowPreferences } from './local-task-workflow-preferences'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import {
  adoptAgentSessionLaunchVerdict,
  planAgentSessionLaunch
} from '@/lib/agent-session/launch/routing/agent-session-launch-plan'
import { createNonSecureContextUuid as newAgentLaunchRequestId } from '../../../shared/identifiers/non-secure-context-uuid'
import { workspaceKindForWorktreeId } from '../../../shared/agent-launch/contracts/workspace-launch-kind'
import { launchLocalTaskAgentTab } from './local-task-agent-tab-launch'
import type { LaunchAgentInNewTabResult } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'
import type { StructuredLaunchTerminal } from '@/lib/agent-session/launch/structured-agent-session-launch-admission'
import type { StructuredAgentLaunchSettlement } from '@/lib/agent-session/launch/continuation/structured-agent-launch-settlement'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { requestBackgroundTerminalWorktreeMount } from '@/components/terminal/workspace-mounting/background-terminal-worktree-mount'
import { selectLocalTaskHostLabel } from '@/local-tasks/local-task-host-label'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import { buildLocalTaskAgentPrompt } from '../../../shared/local-tasks/local-task-agent-prompt'
import { localTaskAncestors } from '../../../shared/local-tasks/local-task-tree'
import type { LocalTaskWorkspaceLink } from '../../../shared/local-tasks/local-task-link-types'
import type { LocalTask } from '../../../shared/local-tasks/local-task-types'
import { isLocalTaskHostInContact } from './local-task-host-contact'
import { localTasksDomainStore } from './local-tasks-domain-store'
import {
  localTaskWorktreeHostId,
  selectLocalTaskWorkspace
} from './local-task-workspace-resolution'
import {
  chatSessionIds,
  findChatTabForSession,
  recordLocalTaskSession,
  terminalSessionIds,
  type LocalTaskSessionTarget
} from './local-task-session-recording'

export type LocalTaskPromptDelivery = 'auto-submit' | 'draft'

/**
 * The task as the agent's prompt, with every ancestor's title for context (nearest first), and the
 * brief that tells the agent how to write its results back (REQ-022).
 */
export function localTaskPromptFor(task: LocalTask): string {
  const tasks = localTasksDomainStore.getState().tasks
  return buildLocalTaskAgentPrompt(
    task,
    localTaskAncestors(task, new Map(tasks.map((candidate) => [candidate.id, candidate]))),
    { brief: localTaskWorkflowPreferences(task.id).brief }
  )
}

export type LocalTaskSessionLaunchArgs = {
  task: LocalTask
  link: LocalTaskWorkspaceLink
  agent: TuiAgent
  promptDelivery: LocalTaskPromptDelivery
  prompt?: string
  reveal?: boolean
}

function recordTerminal(
  target: LocalTaskSessionTarget | null,
  terminal: LaunchAgentInNewTabResult
): StructuredLaunchTerminal {
  if (!terminal) {
    return { opened: false }
  }
  if (!target) {
    // A session opened for no task yet has nothing to record.
  } else if (terminal.surface.kind === 'local-terminal') {
    void recordLocalTaskSession(target, terminalSessionIds(terminal.surface.tabId))
  } else {
    // Why: a host-published tab is named only once its host answers.
    void terminal.terminalCompletion?.then((completion) => {
      if (completion.tabId) {
        void recordLocalTaskSession(target, terminalSessionIds(completion.tabId))
      }
    })
  }
  return {
    opened: true,
    ...(terminal.surface.kind === 'local-terminal' ? { tabId: terminal.surface.tabId } : {}),
    ...(terminal.terminalCompletion ? { completion: terminal.terminalCompletion } : {}),
    ...(terminal.promptDeliveryResult
      ? { promptDeliveryResult: terminal.promptDeliveryResult }
      : {})
  }
}

function recordChat(
  target: LocalTaskSessionTarget | null,
  settlement: Promise<StructuredAgentLaunchSettlement>,
  provisionalTabId: string | null
): void {
  void settlement.then((settled) => {
    if (!target || (settled.kind !== 'structured' && settled.kind !== 'visibility-unknown')) {
      return
    }
    const tab = findChatTabForSession(useAppStore.getState(), target.worktreeId, settled.sessionId)
    void recordLocalTaskSession(
      target,
      chatSessionIds(tab?.id ?? provisionalTabId, settled.sessionId)
    )
  })
}

/**
 * Opens an agent for a task in its workspace (REQ-010) and records it under the task.
 */
export function launchLocalTaskSession(args: LocalTaskSessionLaunchArgs): boolean {
  const state = useAppStore.getState()
  const located = selectLocalTaskWorkspace(state, args.link)
  if (typeof located === 'string') {
    toast.error(
      located === 'missing'
        ? translate('localTasks.links.workspaceGone', 'The workspace was deleted.')
        : translate('localTasks.links.workspaceUnverifiable', 'Can’t confirm the workspace now.')
    )
    return false
  }
  const hostId = localTaskWorktreeHostId(state, located)
  if (!isLocalTaskHostInContact(state, hostId)) {
    toast.error(
      translate('localTasks.links.hostOffline', '{{host}} is not connected', {
        host: selectLocalTaskHostLabel(state, hostId)
      })
    )
    return false
  }
  const worktreeId = located.id
  const target: LocalTaskSessionTarget = {
    taskId: args.task.id,
    hostId,
    worktreeId,
    instanceId: located.instanceId ?? null,
    agent: args.agent,
    linkedVia: 'start'
  }
  return openLocalTaskAgentSession({
    worktreeId,
    hostId,
    agent: args.agent,
    prompt: args.prompt ?? localTaskPromptFor(args.task),
    promptDelivery: args.promptDelivery,
    reveal: args.reveal,
    target
  })
}

/**
 * Opens an agent in a workspace the way Orca opens any new agent tab: the route is planned first so
 * a host that declines its chat opens this same launch as a terminal here. With a `target`, every
 * surface is recorded under its task once it is named.
 */
export function openLocalTaskAgentSession(input: {
  worktreeId: string
  hostId: LocalTaskSessionTarget['hostId']
  agent: TuiAgent
  prompt: string
  promptDelivery: LocalTaskPromptDelivery
  reveal?: boolean
  target: LocalTaskSessionTarget | null
}): boolean {
  const { worktreeId, hostId, agent, prompt, promptDelivery, target } = input
  const reveal = input.reveal !== false
  if (reveal && activateAndRevealWorkspace(worktreeId, { executionHostId: hostId }) === false) {
    return false
  }
  // Why: a workspace this window never opened has no mounted terminals; ask for this tab's.
  const mountHidden = (terminal: LaunchAgentInNewTabResult): LaunchAgentInNewTabResult => {
    if (!reveal && terminal?.surface.kind === 'local-terminal') {
      requestBackgroundTerminalWorktreeMount({ worktreeId, tabIds: [terminal.surface.tabId] })
    }
    return terminal
  }
  const plan = planAgentSessionLaunch(useAppStore.getState(), {
    requestId: newAgentLaunchRequestId(),
    agent,
    workspace: { kind: workspaceKindForWorktreeId(worktreeId), worktreeId },
    prompt,
    promptDelivery
  })
  const result = launchLocalTaskAgentTab({
    agent,
    worktreeId,
    prompt,
    promptDelivery,
    launchSource: 'unknown',
    ...(reveal ? {} : { activate: false }),
    agentSessionLaunchPlan: plan,
    onStructuredHostDeclined: () =>
      recordTerminal(
        target,
        mountHidden(
          launchLocalTaskAgentTab({
            agent,
            worktreeId,
            prompt,
            promptDelivery,
            launchSource: 'unknown',
            ...(reveal ? {} : { activate: false }),
            agentSessionLaunchPlan: adoptAgentSessionLaunchVerdict({
              route: 'terminal-tui',
              requestId: plan.requestId,
              agent,
              worktreeId
            })
          })
        )
      )
  })
  if (!result) {
    toast.error(translate('localTasks.links.sessionFailed', 'The agent could not be started.'))
    return false
  }
  if (result.structuredSettlement) {
    recordChat(
      target,
      result.structuredSettlement,
      result.surface.kind === 'local-chat' ? result.surface.tabId : null
    )
  } else {
    recordTerminal(target, mountHidden(result))
  }
  return true
}
