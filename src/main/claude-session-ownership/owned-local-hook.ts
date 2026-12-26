import type { AgentHookEventPayload } from '../../shared/agent-hook-listener/listener-event'
import type { HookListenerState } from '../../shared/agent-hook-listener/listener-state'
import { normalizeHookPayload } from '../../shared/agent-hook-listener/normalization/normalize-hook-payload'
import type { AgentHookSource } from '../../shared/agent-hook-listener/transport/agent-hook-relay'
import { checkOwnerAfterRefusedClaudeHook } from '../../shared/claude-session-ownership/claude-session-activity'

/** What the guard asks of the hook server's collaborators. */
type PaneOwnerParts = {
  aliases: { resolve(paneKey: string): string }
  exits: { get(paneKey: string): object | undefined }
  presence: { checkAfterHook(event: AgentHookEventPayload, row: AgentHookEventPayload): void }
}

/** Seats the Claude session-ownership guard around the hook server's pane-scoped local normalization. */
export function normalizeOwnedLocalHook(
  state: HookListenerState,
  hook: {
    paneKey: string
    source: AgentHookSource
    body: unknown
    env: string
    isReplay: boolean
  },
  { aliases, exits, presence }: PaneOwnerParts
): AgentHookEventPayload | null {
  const { paneKey, source, body, env, isReplay } = hook
  // An exited owner has nothing left to protect; its relaunch must not be refused as a background call.
  if (exits.get(aliases.resolve(paneKey))) {
    state.claudeSessionActivityByPaneKey.delete(paneKey)
  }
  const event = normalizeHookPayload(state, source, body, env, { isReplay })
  if (!event && !isReplay) {
    checkOwnerAfterRefusedClaudeHook(state, body, (key, sender, owner) =>
      presence.checkAfterHook(
        {
          ...owner,
          paneKey: key,
          agentPresence: {
            ...owner.agentPresence,
            agent: owner.agentPresence?.agent ?? 'claude',
            process: sender
          }
        },
        owner
      )
    )
  }
  return event
}
