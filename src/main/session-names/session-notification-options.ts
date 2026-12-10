import { sliceAtCodeUnitLimit } from '../../shared/text/surrogate-safe-text-slice'
import {
  NOTIFICATION_TITLE_CONTEXT_MAX_LENGTH,
  buildNotificationOptions,
  hasAgentNotificationSnapshot,
  translateWorkspace
} from '../ipc/notifications/notification-options'

type BuildNotificationOptions = typeof buildNotificationOptions

// Bounded like the workspace context it sits beside in the title.
function normalizeSessionTitle(value: string | undefined): string {
  const normalized = value?.replace(/\s+/g, ' ').trim() ?? ''
  return normalized.length <= NOTIFICATION_TITLE_CONTEXT_MAX_LENGTH
    ? normalized
    : `${sliceAtCodeUnitLimit(normalized, NOTIFICATION_TITLE_CONTEXT_MAX_LENGTH - 1)}…`
}

/** Names the session ahead of the workspace in the title; body and status stay the event's own. */
export function buildSessionNotificationOptions(
  args: Parameters<BuildNotificationOptions>[0],
  translate?: Parameters<BuildNotificationOptions>[1]
): ReturnType<BuildNotificationOptions> {
  const session = normalizeSessionTitle(args.sessionTitle)
  if (!session || args.source === 'test') {
    return buildNotificationOptions(args, translate)
  }
  if (args.source !== 'terminal-bell' && hasAgentNotificationSnapshot(args)) {
    const options = buildNotificationOptions(args, translate)
    return { ...options, title: `${session} · ${options.title}` }
  }
  // Bells and snapshot-free completions name the workspace through a translated template.
  const workspace =
    args.worktreeLabel ?? translateWorkspace(translate ?? ((_key, fallback) => fallback))
  return buildNotificationOptions(
    { ...args, worktreeLabel: `${session} · ${workspace}` },
    translate
  )
}
