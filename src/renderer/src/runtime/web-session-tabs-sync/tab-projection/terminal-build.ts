import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type {
  TerminalLayoutSnapshot,
  TerminalTab
} from '../../../../../shared/workspace-layout/terminal-tab-types'
import { normalizeTerminalLayoutPtyOwnership } from '../../../../../shared/workspace-layout/terminal-topology/terminal-layout-pty-ownership'
import { resolvePaneAgentOwnerRecord } from '../../../../../shared/agent-status/identity/pane-agent-owner'
import { normalizeCompatibleAgentTitleForOwner } from '../../../../../shared/agent-status/title/agent-title-owner'
import { getRemoteRuntimePtyEnvironmentId } from '../../hosted-terminals/identity/remote-runtime-pty-owner'
import {
  parseRemoteRuntimePtyId,
  toRemoteRuntimePtyId
} from '../../../../../shared/remote-runtime/remote-runtime-pty-id'
import { isHostTerminalCurrentlySlept } from '@/components/terminal-pane/pty-transport/remote-runtime/attachment/host-slept-terminals'
import { toWebTerminalSurfaceTabId } from '../../../../../shared/workspace-layout/terminal-surface-id'
import type { MirroredTerminalTab, ReadyTerminalSurface } from '../state'
import type { RuntimeMobileSessionTerminalClientTab } from '../../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import { chooseRemoteTerminalLayout, isTerminalSurfaceTab } from './terminal-surfaces'
import {
  hasMirroredTerminalBindingChanged,
  mirrorHostManualName,
  mirroredSessionNameOwnership,
  previousMirroredLeafPtyId,
  resolveMirroredGeneratedTitle
} from '../../../session-names/mirror-host-manual-name'

function pendingBindingBelongsToEnvironment(
  ptyId: string,
  environmentId: string,
  terminalPtyMode: 'local' | 'remote'
): boolean {
  const ownerEnvironmentId = getRemoteRuntimePtyEnvironmentId(ptyId)
  return terminalPtyMode === 'local'
    ? ownerEnvironmentId === null
    : ownerEnvironmentId === environmentId
}

/** Keep a known pane binding while the host briefly publishes its surface as pending. */
function retainPendingTerminalBindings(
  surfaces: readonly RuntimeMobileSessionTerminalClientTab[],
  existingLayout: TerminalLayoutSnapshot | undefined,
  ptyIdsByLeafId: Record<string, string>,
  environmentId: string,
  terminalPtyMode: 'local' | 'remote'
): Record<string, string> {
  const existingBindings = existingLayout?.ptyIdsByLeafId
  if (!existingBindings) {
    return ptyIdsByLeafId
  }
  let retained = ptyIdsByLeafId
  for (const surface of surfaces) {
    if (surface.status !== 'pending-handle' || Object.hasOwn(retained, surface.leafId)) {
      continue
    }
    const priorPtyId = existingBindings[surface.leafId]
    if (
      !priorPtyId ||
      !pendingBindingBelongsToEnvironment(priorPtyId, environmentId, terminalPtyMode)
    ) {
      continue
    }
    if (retained === ptyIdsByLeafId) {
      retained = { ...ptyIdsByLeafId }
    }
    retained[surface.leafId] = priorPtyId
  }
  return retained
}

function chooseActiveSurface(
  surfaces: readonly RuntimeMobileSessionTerminalClientTab[],
  requestedLeafId: string | undefined,
  existingLayout: TerminalLayoutSnapshot | undefined
): RuntimeMobileSessionTerminalClientTab {
  const surfaceForLeaf = (leafId: string | null | undefined) =>
    leafId ? surfaces.find((surface) => surface.leafId === leafId) : undefined
  return (
    surfaceForLeaf(requestedLeafId) ??
    surfaceForLeaf(existingLayout?.activeLeafId) ??
    surfaces.find((surface) => surface.isActive) ??
    surfaces[0]!
  )
}

/** A pane the host marks slept keeps its binding as the wake hint, but its old terminal is no longer live. */
function collectSleptPtyIds(
  surfaces: readonly RuntimeMobileSessionTerminalClientTab[],
  layout: TerminalLayoutSnapshot,
  ptyIdsByLeafId: Record<string, string>,
  environmentId: string,
  terminalPtyMode: 'local' | 'remote'
): Set<string> {
  const sleptPtyIds = new Set<string>()
  for (const surface of surfaces) {
    const ptyId = layout.ptyIdsByLeafId?.[surface.leafId] ?? ptyIdsByLeafId[surface.leafId]
    if (surface.status !== 'pending-handle' || !ptyId) {
      continue
    }
    const handle =
      terminalPtyMode === 'local' ? ptyId : (parseRemoteRuntimePtyId(ptyId)?.handle ?? null)
    if (
      surface.agentStatus?.paneSleep ||
      (handle !== null && isHostTerminalCurrentlySlept(environmentId, handle))
    ) {
      sleptPtyIds.add(ptyId)
    }
  }
  return sleptPtyIds
}

/** For each leaf the layout pruned, the surface that kept its terminal. */
function mapPrunedLeavesToRetainedSurfaces(
  surfaces: readonly RuntimeMobileSessionTerminalClientTab[],
  layoutPtyEntries: readonly [string, string][],
  ptyIdsByLeafId: Record<string, string>
): Map<string, RuntimeMobileSessionTerminalClientTab> {
  const retainedLeafIdByPtyId = new Map(layoutPtyEntries.map(([leafId, ptyId]) => [ptyId, leafId]))
  const surfaceByLeafId = new Map(surfaces.map((surface) => [surface.leafId, surface]))
  const retainedSurfaceByPrunedLeafId = new Map<string, RuntimeMobileSessionTerminalClientTab>()
  for (const [leafId, ptyId] of Object.entries(ptyIdsByLeafId)) {
    const retainedLeafId = retainedLeafIdByPtyId.get(ptyId)
    const retainedSurface =
      retainedLeafId && retainedLeafId !== leafId ? surfaceByLeafId.get(retainedLeafId) : undefined
    if (retainedSurface) {
      retainedSurfaceByPrunedLeafId.set(leafId, retainedSurface)
    }
  }
  return retainedSurfaceByPrunedLeafId
}

/** Idle headless panes publish default Terminal; retain known title until a ready surface supplies one. */
function resolveTabTitle(
  hostTitle: string,
  activeSurface: RuntimeMobileSessionTerminalClientTab,
  retained: TerminalTab | undefined
): string {
  const isPlaceholder =
    hostTitle === '' || (activeSurface.status === 'pending-handle' && hostTitle === 'Terminal')
  const retainedTitle = isPlaceholder
    ? retained?.title?.trim() || retained?.defaultTitle?.trim()
    : undefined
  return retainedTitle || hostTitle || 'Terminal'
}

/** Color, pin and view mode echo back through host snapshots, so the client's own record wins and the host's applies only without a prior tab. */
function resolveEchoedPresentation(
  surfaces: readonly RuntimeMobileSessionTerminalClientTab[],
  existing: TerminalTab | undefined
): Pick<TerminalTab, 'color' | 'isPinned' | 'viewMode'> {
  const viewMode = existing
    ? existing.viewMode
    : surfaces.find((surface) => surface.viewMode)?.viewMode
  return {
    color:
      (existing ? existing.color : surfaces.find((surface) => surface.color != null)?.color) ??
      null,
    isPinned: existing ? existing.isPinned === true : surfaces.some((surface) => surface.isPinned),
    ...(viewMode ? { viewMode } : {})
  }
}

/** Constructs mirrored terminal tabs from the mobile session status payload, normalising Pi-compatible agent titles under launch ownership. */
export function buildMirroredTerminalTabs(
  snapshot: RuntimeMobileSessionTabsResult,
  environmentId: string,
  existingById: ReadonlyMap<string, TerminalTab>,
  existingLayoutsByTabId: Readonly<Record<string, TerminalLayoutSnapshot>>,
  existingLivePtyIdsByTabId: Readonly<Record<string, readonly string[]>>,
  sortOffset: number,
  now: number,
  focusTarget?: { parentTabId: string; leafId: string },
  terminalPtyMode: 'local' | 'remote' = 'remote'
): MirroredTerminalTab[] {
  const groups = new Map<string, RuntimeMobileSessionTerminalClientTab[]>()
  for (const tab of snapshot.tabs.filter(isTerminalSurfaceTab)) {
    const group = groups.get(tab.parentTabId) ?? []
    group.push(tab)
    groups.set(tab.parentTabId, group)
  }

  return [...groups.entries()].map(([parentTabId, surfaces], index) => {
    const localTabId = toWebTerminalSurfaceTabId(parentTabId)
    const existingLayout = existingLayoutsByTabId[localTabId]
    const requestedActiveLeafId =
      focusTarget?.parentTabId === parentTabId ? focusTarget.leafId : undefined
    const activeSurface = chooseActiveSurface(surfaces, requestedActiveLeafId, existingLayout)
    const ptyIdForSurface = (handle: string): string =>
      terminalPtyMode === 'local' ? handle : toRemoteRuntimePtyId(handle, environmentId)
    const freshPtyIdsByLeafId = Object.fromEntries(
      surfaces
        .filter((surface): surface is ReadyTerminalSurface => surface.status === 'ready')
        .map((surface) => [surface.leafId, ptyIdForSurface(surface.terminal)])
    )
    const ptyIdsByLeafId = retainPendingTerminalBindings(
      surfaces,
      existingLayout,
      freshPtyIdsByLeafId,
      environmentId,
      terminalPtyMode
    )
    const layout = normalizeTerminalLayoutPtyOwnership(
      chooseRemoteTerminalLayout(surfaces, ptyIdsByLeafId, existingLayout, requestedActiveLeafId)
    ).snapshot
    const layoutPtyEntries = Object.entries(layout.ptyIdsByLeafId ?? {})
    const sleptPtyIds = collectSleptPtyIds(
      surfaces,
      layout,
      ptyIdsByLeafId,
      environmentId,
      terminalPtyMode
    )
    // Wake bindings survive Sleep; only ready surfaces or already-live bindings count as activity.
    const livePtyIds = new Set([
      ...Object.values(freshPtyIdsByLeafId),
      ...(existingLivePtyIdsByTabId[localTabId] ?? []).filter((ptyId) => !sleptPtyIds.has(ptyId))
    ])
    const ptyIds = layoutPtyEntries
      .map(([, ptyId]) => ptyId)
      .filter((ptyId) => livePtyIds.has(ptyId))
    const retainedSurfaceByPrunedLeafId =
      layoutPtyEntries.length < Object.keys(ptyIdsByLeafId).length
        ? mapPrunedLeavesToRetainedSurfaces(surfaces, layoutPtyEntries, ptyIdsByLeafId)
        : undefined
    const launchAgent =
      activeSurface.launchAgent ?? surfaces.find((surface) => surface.launchAgent)?.launchAgent
    const ownerRecord = resolvePaneAgentOwnerRecord({
      launchAgent,
      hookAgent: activeSurface.agentStatus?.agentType,
      siblingHookAgent: surfaces.find((surface) => surface.agentStatus?.agentType)?.agentStatus
        ?.agentType
    })
    const existing =
      existingById.get(localTabId) ??
      existingById.get(parentTabId) ??
      surfaces
        .map((surface) => existingById.get(toWebTerminalSurfaceTabId(surface.id)))
        .find((tab): tab is TerminalTab => Boolean(tab))
    // A host window that resolves the session name is its only writer (null clears); a headless or older host's name is a saved cache, so the client resolves its own.
    const hostResolvesSessionTitle = activeSurface.resolvesSessionTitle === true
    const boundTerminalChanged = hasMirroredTerminalBindingChanged(
      previousMirroredLeafPtyId(activeSurface.leafId, existing, existingLayout),
      ptyIdsByLeafId[activeSurface.leafId] ?? null
    )
    const { retainPreviousName, sessionTitle, hostSlotConflicts } = mirroredSessionNameOwnership(
      activeSurface,
      existing?.aiVaultTitle,
      existingLayout?.activeLeafId,
      boundTerminalChanged,
      existing?.generatedTitleOwner
    )
    const { generatedTitle, generatedTitleOwner, rejectedHostGeneratedTitle } =
      resolveMirroredGeneratedTitle(activeSurface, existing, {
        retainPreviousName,
        sessionTitle,
        hostSlotConflicts
      })
    const rawHostTitle = activeSurface.title.trim()
    const hostTitle =
      hostSlotConflicts ||
      (rejectedHostGeneratedTitle && rawHostTitle === rejectedHostGeneratedTitle)
        ? ''
        : rawHostTitle
    const retainClientTitle = retainPreviousName && !hostResolvesSessionTitle
    const title = normalizeCompatibleAgentTitleForOwner(
      resolveTabTitle(hostTitle, activeSurface, retainClientTitle ? existing : undefined),
      ownerRecord?.agent,
      { ownerIsLaunch: ownerRecord?.ownerIsLaunch === true }
    )
    const quickCommandLabel =
      activeSurface.quickCommandLabel?.trim() ||
      (retainPreviousName ? existing?.quickCommandLabel?.trim() : undefined)
    // Why: startupCwd is host-owned launch metadata; once the host omits it, don't resurrect stale subdirectory intent.
    const startupCwd =
      activeSurface.startupCwd || surfaces.find((surface) => surface.startupCwd)?.startupCwd
    // Fork (session-names): the host's explicit rename rides the session slot as manual evidence.
    const aiVaultTitle = mirrorHostManualName(sessionTitle, activeSurface.customTitle)
    return {
      tab: {
        id: localTabId,
        ptyId: ptyIdsByLeafId[activeSurface.leafId] ?? null,
        worktreeId: snapshot.worktree,
        title,
        defaultTitle: (retainClientTitle && existing?.defaultTitle) || title,
        ...(generatedTitle ? { generatedTitle } : {}),
        ...(generatedTitle && generatedTitleOwner ? { generatedTitleOwner } : {}),
        ...(aiVaultTitle ? { aiVaultTitle } : {}),
        ...(hostResolvesSessionTitle && !hostSlotConflicts
          ? { sessionTitleFromHost: true as const }
          : {}),
        // Host omits client recovery ledger; preserve it or every snapshot rearms remount allowance (b5cfc6ca).
        ...(existing?.recovery ? { recovery: existing.recovery } : {}),
        // Host omits the client remount counter; dropping it remounts the pane and loses its held keys.
        ...(existing?.generation ? { generation: existing.generation } : {}),
        ...(quickCommandLabel ? { quickCommandLabel } : {}),
        ...(startupCwd ? { startupCwd } : {}),
        // Host manual names outrank client saved-session titles for CLI/phone parity; older hosts omit them, so retain local names (#29975).
        customTitle:
          activeSurface.customTitle !== undefined
            ? activeSurface.customTitle
            : retainPreviousName
              ? (existing?.customTitle ?? null)
              : null,
        ...resolveEchoedPresentation(surfaces, existing),
        sortOrder: sortOffset + index,
        createdAt: existing?.createdAt ?? now + index,
        // Why: launchAgent is host-owned lifecycle metadata; once the host omits it, don't resurrect stale startup intent.
        ...(launchAgent ? { launchAgent } : {})
      },
      hostTabId: parentTabId,
      ptyIds,
      layout,
      ...(retainedSurfaceByPrunedLeafId ? { retainedSurfaceByPrunedLeafId } : {})
    }
  })
}
