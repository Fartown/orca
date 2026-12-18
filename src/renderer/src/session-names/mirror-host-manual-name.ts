import type { RuntimeMobileSessionTerminalClientTab } from '../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { AiVaultSessionTitle } from '../../../shared/ai-vault/contracts/ai-vault-session-title'
import type { AgentStatusEntry } from '../../../shared/agent-status/contracts/agent-status-types'
import { agentProviderSessionsEqual } from '../../../shared/agent-session/lifecycle/resume/agent-provider-session-equality'
import { makePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import type {
  TerminalLayoutSnapshot,
  TerminalTab
} from '../../../shared/workspace-layout/terminal-tab-types'
import type { MirrorSessionOwner } from './mirrored-generated-title-ownership'

export { resolveMirroredGeneratedTitle } from './mirrored-generated-title-ownership'

/** An explicit host rename is manual evidence, not an unverified Provider name. */
export function mirrorHostManualName(
  slot: AiVaultSessionTitle | null | undefined,
  manual: string | null | undefined
): AiVaultSessionTitle | null | undefined {
  return slot && manual !== undefined ? { ...slot, manualTitle: manual?.trim() || null } : slot
}

export function previousMirroredLeafPtyId(
  leafId: string,
  existingTab: Pick<TerminalTab, 'ptyId'> | undefined,
  existingLayout: Pick<TerminalLayoutSnapshot, 'activeLeafId' | 'ptyIdsByLeafId'> | undefined
): string | null {
  const layoutPtyId = existingLayout?.ptyIdsByLeafId?.[leafId]
  if (layoutPtyId) {
    return layoutPtyId
  }
  if (!existingLayout?.activeLeafId || existingLayout.activeLeafId === leafId) {
    return existingTab?.ptyId ?? null
  }
  return null
}

export function hasMirroredTerminalBindingChanged(
  previousPtyId: string | null | undefined,
  nextPtyId: string | null | undefined
): boolean {
  return Boolean(previousPtyId && nextPtyId && previousPtyId !== nextPtyId)
}

export function collectReplacedMirroredTerminalPaneKeys(
  existingTabs: readonly Pick<TerminalTab, 'id' | 'ptyId'>[],
  existingLayoutsByTabId: Readonly<Record<string, TerminalLayoutSnapshot>>,
  mirroredTerminalTabs: readonly {
    tab: Pick<TerminalTab, 'id'>
    layout: Pick<TerminalLayoutSnapshot, 'ptyIdsByLeafId'>
  }[]
): ReadonlySet<string> {
  const existingById = new Map(existingTabs.map((tab) => [tab.id, tab]))
  const replaced = new Set<string>()
  for (const { tab, layout } of mirroredTerminalTabs) {
    const existingTab = existingById.get(tab.id)
    const existingLayout = existingLayoutsByTabId[tab.id]
    for (const [leafId, nextPtyId] of Object.entries(layout.ptyIdsByLeafId ?? {})) {
      const previousPtyId = previousMirroredLeafPtyId(leafId, existingTab, existingLayout)
      if (hasMirroredTerminalBindingChanged(previousPtyId, nextPtyId)) {
        replaced.add(makePaneKey(tab.id, leafId))
      }
    }
  }
  return replaced
}

export function hostAgentStatusSupersedesClientSession(
  existing:
    | (Pick<AgentStatusEntry, 'agentType' | 'providerSession'> &
        Partial<Pick<AgentStatusEntry, 'state'>>)
    | undefined,
  hostEntry:
    | (Pick<
        AgentStatusEntry,
        'agentType' | 'providerSession' | 'sessionBoundary' | 'restoredUnconfirmed'
      > &
        Partial<Pick<AgentStatusEntry, 'state'>>)
    | null
    | undefined,
  existingConversation?: Pick<AgentStatusEntry, 'providerSession'> & {
    agent?: AgentStatusEntry['agentType']
  }
): boolean {
  if (!existing || !hostEntry || hostEntry.restoredUnconfirmed === true) {
    return false
  }
  const agentChanged = Boolean(
    existing.agentType &&
    existing.agentType !== 'unknown' &&
    hostEntry.agentType &&
    hostEntry.agentType !== 'unknown' &&
    existing.agentType !== hostEntry.agentType
  )
  if (agentChanged) {
    return true
  }
  const clientSession =
    existing.providerSession ??
    (existingConversation && existingConversation.agent === existing.agentType
      ? existingConversation.providerSession
      : undefined)
  const sameProviderSession = Boolean(
    clientSession &&
    hostEntry.providerSession &&
    agentProviderSessionsEqual(hostEntry.agentType, clientSession, hostEntry.providerSession)
  )
  if (sameProviderSession) {
    return false
  }
  if (clientSession && hostEntry.providerSession) {
    return true
  }
  if (hostEntry.sessionBoundary !== true) {
    return false
  }
  // A stale idle SessionStart carrying a session id cannot wipe a working client OSC turn that cleared its prior id on done->working.
  return !(
    !clientSession &&
    hostEntry.providerSession &&
    hostEntry.state === 'done' &&
    existing.state !== undefined &&
    existing.state !== 'done'
  )
}

/** The same test for a mirrored patch, which holds the pane's conversation in its map. */
export function hostSwitchedClientSession(
  existing: Parameters<typeof hostAgentStatusSupersedesClientSession>[0],
  hostEntry: AgentStatusEntry,
  conversations: Readonly<
    Record<string, Parameters<typeof hostAgentStatusSupersedesClientSession>[2]>
  >
): boolean {
  return hostAgentStatusSupersedesClientSession(
    existing,
    hostEntry,
    conversations[hostEntry.paneKey]
  )
}

/** The client's previous status for a pane, hidden once its leaf rebound to a new PTY. */
export function statusUnlessReplaced<Status>(
  statuses: { get: (paneKey: string) => Status | undefined },
  replacedPaneKeys: ReadonlySet<string>
): (paneKey: string) => Status | undefined {
  return (paneKey) => (replacedPaneKeys.has(paneKey) ? undefined : statuses.get(paneKey))
}

/** A rebound leaf's previous conversation identity is retired before the host rows are read. */
export function retireReplacedConversations<View>(
  draft: { delete: (paneKey: string) => unknown; view: () => View },
  replacedPaneKeys: ReadonlySet<string>
): View {
  replacedPaneKeys.forEach((paneKey) => draft.delete(paneKey))
  return draft.view()
}

type MirrorSlot = AiVaultSessionTitle | null | undefined

export function mirroredSessionNameOwnership(
  surface: Pick<
    RuntimeMobileSessionTerminalClientTab,
    'leafId' | 'agentStatus' | 'aiVaultTitle' | 'resolvesSessionTitle'
  >,
  previousSlot: MirrorSlot,
  previousLeafId: string | null | undefined,
  boundTerminalChanged = false,
  previousGeneratedTitleOwner?: MirrorSessionOwner | null
) {
  const status = surface.agentStatus
  const id = status?.providerSession?.id
  const previousOwner = previousSlot ?? previousGeneratedTitleOwner
  const conflicts = (owner: { agent: string; sessionId: string } | null | undefined): boolean =>
    Boolean(
      owner &&
      ((id && id !== owner.sessionId) ||
        (status?.agentType && status.agentType !== 'unknown' && status.agentType !== owner.agent))
    )
  const published = surface.aiVaultTitle
  const authoritative = surface.resolvesSessionTitle === true
  const unownedBoundary = status?.sessionBoundary === true && !id
  const terminalBindingBroken =
    boundTerminalChanged &&
    !(
      id &&
      previousOwner?.sessionId === id &&
      (!status?.agentType ||
        status.agentType === 'unknown' ||
        status.agentType === previousOwner.agent)
    )
  const retainPreviousName =
    !unownedBoundary &&
    !terminalBindingBroken &&
    (!id || previousOwner?.sessionId === id) &&
    (!previousLeafId || previousLeafId === surface.leafId) &&
    !(authoritative && !published?.title.trim()) &&
    !conflicts(previousOwner) &&
    !(
      previousSlot &&
      authoritative &&
      published &&
      (published.agent !== previousSlot.agent || published.sessionId !== previousSlot.sessionId)
    )
  const baseHostSlotConflicts = conflicts(published) || Boolean(unownedBoundary && published)
  let sessionTitle: MirrorSlot = null
  if (authoritative) {
    if (!baseHostSlotConflicts && published?.title.trim()) {
      sessionTitle = published
    }
  } else if (retainPreviousName && previousSlot) {
    sessionTitle = previousSlot
  } else if (id && published?.sessionId === id && status?.agentType === published.agent) {
    // A saved headless slot can seed the client only when the current pane identifies its owner.
    sessionTitle = published
  }
  // A headless host's cached slot without a matching live owner cannot leak its saved title or task.
  const unownedHeadlessSlot = Boolean(
    !authoritative &&
    published &&
    (!sessionTitle ||
      published.sessionId !== sessionTitle.sessionId ||
      published.agent !== sessionTitle.agent)
  )
  const hostSlotConflicts = baseHostSlotConflicts || unownedHeadlessSlot
  return { retainPreviousName, sessionTitle, hostSlotConflicts }
}
