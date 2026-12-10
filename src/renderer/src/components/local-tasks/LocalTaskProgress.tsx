import { useMemo } from 'react'
import { Folder, GitBranch } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentStateDot, type AgentDotState } from '@/components/agent/status/AgentStateDot'
import { ReviewIcon } from '@/components/github/review-status-icon'
import { getReviewChecksTone } from '@/components/github/review-state-presentation'
import { getReviewLabel } from '@/components/sidebar/workspace-card/review/worktree-review-presentation'
import type { WorktreeCardPrDisplay } from '@/components/sidebar/workspace-card/review/worktree-card-pr-display'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import type { LocalTaskIndex } from '@/local-tasks/local-task-grouping'
import { useLocalTaskHostInContact } from '@/local-tasks/local-task-host-contact'
import {
  useLocalTaskSessionLinks,
  useLocalTaskWorkspaceLink
} from '@/local-tasks/local-task-link-selectors'
import { localTaskWorkspaceFamilyIds } from '../../../../shared/local-tasks/local-task-hierarchy'
import {
  useLocalTasksDomain,
  type LocalTasksDomainState
} from '@/local-tasks/local-tasks-domain-store'
import {
  selectLocalTaskSessionProgress,
  useLocalTaskSessionProgress
} from '@/local-tasks/local-task-session-progress'
import { localTaskAttentionKindLabel } from '@/local-tasks/local-task-attention-copy'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import {
  selectLocalTaskWorkspace,
  localTaskWorktreeHostId
} from '@/local-tasks/local-task-workspace-resolution'
import {
  localTaskReviewKeys,
  resolveLocalTaskReview
} from '@/local-tasks/local-task-workspace-review'
import type { Worktree } from '../../../../shared/worktree/types'
import type {
  LocalTaskSessionLink,
  LocalTaskSessionState,
  LocalTaskWorkspaceLink
} from '../../../../shared/local-tasks/local-task-link-types'
import type { LocalTask } from '../../../../shared/local-tasks/local-task-types'

const SESSION_DOTS_MAX = 3

/** The agent dot a task session shows for its state. */
export function localTaskSessionDotState(state: LocalTaskSessionState): AgentDotState {
  switch (state) {
    case 'working':
    case 'waiting':
    case 'blocked':
    case 'done':
    case 'idle':
    case 'unverifiable':
      return state
    case 'missing':
      return 'unconfirmed'
    case 'exited':
    case 'unknown':
      return 'idle'
  }
}

export function localTaskSessionStateLabel(state: LocalTaskSessionState): string {
  switch (state) {
    case 'working':
      return translate('localTasks.links.state.working', 'Working')
    case 'waiting':
      return translate('localTasks.links.state.waiting', 'Waiting for you')
    case 'blocked':
      return translate('localTasks.links.state.blocked', 'Blocked')
    case 'done':
      return translate('localTasks.links.state.done', 'Finished a turn')
    case 'idle':
      return translate('localTasks.links.state.idle', 'Idle')
    case 'exited':
      return translate('localTasks.links.state.exited', 'Ended')
    case 'missing':
      return translate('localTasks.links.state.missing', 'Session not found')
    case 'unknown':
      return translate('localTasks.links.state.unknown', 'Status unknown')
    case 'unverifiable':
      return translate('localTasks.links.state.unverifiable', 'Can’t confirm')
  }
}

export function LocalTaskSessionDot({
  link,
  size = 'sm'
}: {
  link: LocalTaskSessionLink
  size?: 'sm' | 'md'
}): React.JSX.Element | null {
  const progress = useLocalTaskSessionProgress(link)
  if (!progress) {
    return null
  }
  return (
    <AgentStateDot
      state={localTaskSessionDotState(progress.state)}
      size={size}
      title={translate('localTasks.links.sessionDot', 'Session · {{state}}', {
        state: localTaskSessionStateLabel(progress.state)
      })}
    />
  )
}

/** The linked workspace's row (or why there is none), subscribed for this one link only. */
export function useLocalTaskWorkspace(
  link: LocalTaskWorkspaceLink | null
): Worktree | 'missing' | 'unverifiable' | null {
  return useAppStore((state) => (link ? selectLocalTaskWorkspace(state, link) : null))
}

export function useLocalTaskWorkspaceHostId(worktree: Worktree | null): string | null {
  return useAppStore((state) => (worktree ? localTaskWorktreeHostId(state, worktree) : null))
}

/** The same review the sidebar card shows, read from the two cache entries for this workspace. */
export function useLocalTaskReview(worktree: Worktree | null): WorktreeCardPrDisplay | null {
  const repo = useAppStore((state) =>
    worktree ? getIndexedRepoMap(state.repos).get(worktree.repoId) : undefined
  )
  const settings = useAppStore((state) => state.settings)
  const keys = useMemo(
    () => (worktree ? localTaskReviewKeys(worktree, repo, settings) : null),
    [repo, settings, worktree]
  )
  const hostedEntry = useAppStore((state) =>
    keys?.hostedReviewKey ? state.hostedReviewCache[keys.hostedReviewKey] : undefined
  )
  const prEntry = useAppStore((state) =>
    keys?.prCacheKey ? state.prCache?.[keys.prCacheKey] : undefined
  )
  return useMemo(
    () => (worktree ? resolveLocalTaskReview(worktree, hostedEntry, prEntry) : null),
    [hostedEntry, prEntry, worktree]
  )
}

export function localTaskReviewStateLabel(review: WorktreeCardPrDisplay): string {
  const label = getReviewLabel(review)
  switch (review.state) {
    case 'merged':
      return translate('localTasks.links.review.merged', '{{label}} merged', { label })
    case 'closed':
      return translate('localTasks.links.review.closed', '{{label}} closed', { label })
    case 'draft':
      return translate('localTasks.links.review.draft', '{{label}} draft', { label })
    case 'open':
    case undefined:
      return translate('localTasks.links.review.open', '{{label}} open', { label })
  }
}

export function localTaskChecksLabel(status: WorktreeCardPrDisplay['status']): string | null {
  switch (status) {
    case 'success':
      return translate('localTasks.links.checks.success', 'Checks passing')
    case 'failure':
      return translate('localTasks.links.checks.failure', 'Checks failing')
    case 'pending':
      return translate('localTasks.links.checks.pending', 'Checks running')
    case 'neutral':
    case undefined:
      return null
  }
}

/** PR state with its number; an out-of-contact host's cached state is not shown as current. */
export function LocalTaskReviewBadge({
  review,
  inContact
}: {
  review: WorktreeCardPrDisplay
  inContact: boolean
}): React.JSX.Element {
  const checks = localTaskChecksLabel(review.status)
  const label = inContact
    ? [localTaskReviewStateLabel(review), checks].filter(Boolean).join(' · ')
    : translate('localTasks.links.review.unverifiable', '{{label}} state can’t be confirmed', {
        label: getReviewLabel(review)
      })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-0.5 font-mono text-2xs text-muted-foreground',
            !inContact && 'opacity-60'
          )}
        >
          <ReviewIcon
            review={review}
            className={cn('size-3', inContact && getReviewChecksTone(review.status))}
            variant="generic"
          />
          #{review.number}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

function WorkspaceMarker({
  link,
  located,
  inContact
}: {
  link: LocalTaskWorkspaceLink
  located: Worktree | 'missing' | 'unverifiable'
  inContact: boolean
}): React.JSX.Element {
  const Icon = link.kind === 'folder' ? Folder : GitBranch
  const name = typeof located === 'string' ? link.nameSnapshot : located.displayName
  const label =
    located === 'missing'
      ? translate('localTasks.links.workspaceGone', 'The workspace was deleted.')
      : located === 'unverifiable' || !inContact
        ? translate('localTasks.links.workspaceUnverifiableNamed', '{{name}} · can’t confirm', {
            name: name ?? link.hostLabelSnapshot ?? ''
          })
        : translate('localTasks.links.workspaceMarker', 'Workspace · {{name}}', {
            name: name ?? ''
          })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex min-w-0 items-center gap-1 text-2xs text-muted-foreground">
          <Icon
            className={cn(
              'size-3 shrink-0',
              located === 'missing'
                ? 'text-destructive'
                : typeof located === 'string' || !inContact
                  ? 'text-muted-foreground/50'
                  : 'text-muted-foreground'
            )}
            aria-label={label}
          />
          {/* Why: a wide list row has room to say which workspace; elsewhere the icon stands alone. */}
          {name ? (
            <span className="hidden max-w-32 truncate @5xl/local-task-list:inline" aria-hidden>
              {name}
            </span>
          ) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

function WorkspaceProgress({
  link,
  sessions
}: {
  link: LocalTaskWorkspaceLink | null
  sessions: LocalTaskSessionLink[]
}): React.JSX.Element | null {
  const located = useLocalTaskWorkspace(link)
  const worktree = located !== null && typeof located !== 'string' ? located : null
  const hostId = useLocalTaskWorkspaceHostId(worktree)
  const inContact = useLocalTaskHostInContact(hostId ?? link?.hostId ?? null)
  const review = useLocalTaskReview(worktree)
  if (!link && sessions.length === 0) {
    return null
  }
  return (
    <span className="flex min-w-0 shrink items-center gap-2">
      {link && located ? (
        <WorkspaceMarker link={link} located={located} inContact={inContact} />
      ) : null}
      <SessionDots sessions={sessions} />
      {review ? <LocalTaskReviewBadge review={review} inContact={inContact} /> : null}
    </span>
  )
}

const SUMMARY_STATE_ORDER: readonly LocalTaskSessionState[] = ['working', 'done', 'idle']

/**
 * What the task's sessions are doing, in words: whatever waits on the user first, then one at
 * work, then the newest. A primitive, so the row re-renders only when the words change.
 */
function selectSessionSummary(
  state: Pick<LocalTasksDomainState, 'progress'>,
  sessions: readonly LocalTaskSessionLink[]
): string | null {
  const agentOf = (link: LocalTaskSessionLink): string | null =>
    isTuiAgent(link.agent) ? getAgentLabel(link.agent) : null
  const say = (link: LocalTaskSessionLink, what: string): string =>
    [agentOf(link), what].filter(Boolean).join(' · ')
  const items = state.progress?.items ?? []
  for (const link of sessions) {
    const item = items.find((candidate) => candidate.taskSessionId === link.id)
    if (item) {
      return say(link, localTaskAttentionKindLabel(item.kind))
    }
  }
  for (const wanted of SUMMARY_STATE_ORDER) {
    const link = sessions.findLast(
      (candidate) => selectLocalTaskSessionProgress(state, candidate)?.state === wanted
    )
    if (link) {
      return say(link, localTaskSessionStateLabel(wanted))
    }
  }
  return null
}

function SessionDots({ sessions }: { sessions: LocalTaskSessionLink[] }): React.JSX.Element | null {
  const summary = useLocalTasksDomain((state) => selectSessionSummary(state, sessions))
  if (sessions.length === 0) {
    return null
  }
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="flex shrink-0 items-center gap-0.5">
        {sessions.slice(-SESSION_DOTS_MAX).map((session) => (
          <LocalTaskSessionDot key={session.id} link={session} />
        ))}
        {sessions.length > SESSION_DOTS_MAX ? (
          <span className="text-2xs text-muted-foreground">
            +{sessions.length - SESSION_DOTS_MAX}
          </span>
        ) : null}
      </span>
      {/* Why: the dots alone say nothing at a glance; a wide list row spells the state out. */}
      {summary ? (
        <span className="hidden max-w-44 truncate text-2xs text-muted-foreground @3xl/local-task-list:inline">
          {summary}
        </span>
      ) : null}
    </span>
  )
}

/**
 * Workspace marker, session dots and PR state for a list row or board card (REQ-012). A task with
 * its own workspace shows it and every session in it, its descendants' included; one that works
 * in an ancestor's shows only the sessions it opened, the ancestor's row carries the workspace.
 */
export function LocalTaskProgressBadges({
  task,
  index
}: {
  task: LocalTask
  index: LocalTaskIndex
}): React.JSX.Element | null {
  const link = useLocalTaskWorkspaceLink(task.id)
  const workspaces = useLocalTasksDomain((state) => state.links.workspaces)
  const familyIds = useMemo(() => {
    if (!link) {
      return [task.id]
    }
    const owners = new Set(workspaces.map((workspace) => workspace.taskId))
    return localTaskWorkspaceFamilyIds(task.id, index, (taskId) => owners.has(taskId))
  }, [index, link, task.id, workspaces])
  const sessions = useLocalTaskSessionLinks(familyIds)
  if (!link) {
    return <SessionDots sessions={sessions} />
  }
  return <WorkspaceProgress link={link} sessions={sessions} />
}
