import { sessionNameSlotEqual } from '../../../../../../shared/session-names/session-name-slot'
import {
  AI_VAULT_ANTIGRAVITY_SESSION_TITLES_RUNTIME_CAPABILITY,
  AI_VAULT_SESSION_TITLE_REFRESH_RUNTIME_CAPABILITY
} from '../../../../../../shared/ai-vault/contracts/ai-vault-runtime-capabilities'
import { lastVerifiedRuntimeStatus } from '../../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { getDecorativeAgentTitleSignature } from '../../../../../../shared/agent-status/title/agent-decorative-title-signature'
import { makePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import { findRegisteredTerminalTab } from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { isKnownHarnessInjectedUserTurnText } from '../../../../../../shared/agent-session/journal/harness-injected-user-turns'
import { isAiVaultTitleAgent } from '../../../../../../shared/ai-vault/contracts/ai-vault-session-title'
import type { AppState } from '@/store/types'
import {
  runtimeHostStatusEntry,
  type RuntimeStatuses
} from '@/store/slices/runtime-status/views/runtime-status-owner'
import {
  readRecordChanges,
  readTabMapChanges
} from '@/store/record-transitions/keyed-record-change-reads'
import type { TerminalTab } from '../../../../../../shared/workspace-layout/terminal-tab-types'
import type { AiVaultTitleRequest } from './ai-vault-tab-title-requests'
import { collectAgentPaneConversations } from '../../identity/pane-agent-conversations'

export function aiVaultTitleRequestKey(request: AiVaultTitleRequest): string {
  return `${request.tabId}\0${request.paneKey}\0${request.executionHostId}\0${request.agent}\0${request.providerSession.id}\0${request.providerSession.transcriptPath ?? ''}`
}

function runtimeHasCapability(
  statuses: RuntimeStatuses,
  environmentId: string,
  capability: string
): boolean {
  return Boolean(
    lastVerifiedRuntimeStatus(
      runtimeHostStatusEntry(statuses, environmentId)
    )?.capabilities?.includes(capability)
  )
}

export function supportsSessionTitleRefresh(
  statuses: RuntimeStatuses,
  request: AiVaultTitleRequest
): boolean {
  const host = request.executionHostId
  return (
    host === 'local' ||
    (host.startsWith('runtime:') &&
      runtimeHasCapability(
        statuses,
        host.slice(8),
        AI_VAULT_SESSION_TITLE_REFRESH_RUNTIME_CAPABILITY
      ))
  )
}

/** Older paired hosts reject `antigravity` in `aiVault.resolveSessionTitles`; skip until advertised. */
export function supportsAiVaultTitleRequest(
  statuses: RuntimeStatuses,
  request: AiVaultTitleRequest
): boolean {
  if (request.agent !== 'antigravity' || request.executionHostId === 'local') {
    return true
  }
  return (
    request.executionHostId.startsWith('runtime:') &&
    runtimeHasCapability(
      statuses,
      request.executionHostId.slice(8),
      AI_VAULT_ANTIGRAVITY_SESSION_TITLES_RUNTIME_CAPABILITY
    )
  )
}

/** Execution hosts whose title-refresh or agent support flipped. Host-status pings arrive constantly, so callers check this
 * before paying for a full tab/conversation catalog walk. */
export function changedTitleRefreshHosts(
  current: RuntimeStatuses,
  prior: RuntimeStatuses
): Set<string> {
  const changed = new Set<string>()
  if (current === prior) {
    return changed
  }
  for (const environmentId of new Set([...current.keys(), ...prior.keys()])) {
    if (
      current.get(environmentId) !== prior.get(environmentId) &&
      (runtimeHasCapability(
        current,
        environmentId,
        AI_VAULT_SESSION_TITLE_REFRESH_RUNTIME_CAPABILITY
      ) !==
        runtimeHasCapability(
          prior,
          environmentId,
          AI_VAULT_SESSION_TITLE_REFRESH_RUNTIME_CAPABILITY
        ) ||
        runtimeHasCapability(
          current,
          environmentId,
          AI_VAULT_ANTIGRAVITY_SESSION_TITLES_RUNTIME_CAPABILITY
        ) !==
          runtimeHasCapability(
            prior,
            environmentId,
            AI_VAULT_ANTIGRAVITY_SESSION_TITLES_RUNTIME_CAPABILITY
          ))
    ) {
      changed.add(`runtime:${environmentId}`)
    }
  }
  return changed
}

type StoredTitle = TerminalTab['aiVaultTitle']

/** Older hosts name Claude sessions with harness markup such as /clear's command caveat. */
export function isClaudeHarnessTitle(title: { agent: string; title: string }): boolean {
  return title.agent === 'claude' && isKnownHarnessInjectedUserTurnText(title.title)
}

function storedTitleKey(worktreeId: string, tabId: string): string {
  return `${worktreeId}\0${tabId}`
}

/** Reads each request's saved title from its own workspace, visiting only the request workspaces' tabs. */
export function storedAiVaultTitles(
  state: AppState,
  requests: readonly AiVaultTitleRequest[]
): (request: AiVaultTitleRequest) => StoredTitle {
  const stored = new Map<string, StoredTitle>()
  for (const worktreeId of new Set(requests.map((request) => request.worktreeId))) {
    for (const tab of state.tabsByWorktree[worktreeId] ?? []) {
      const key = storedTitleKey(worktreeId, tab.id)
      if (!stored.has(key)) {
        stored.set(key, tab.aiVaultTitle)
      }
    }
  }
  return (request) => stored.get(storedTitleKey(request.worktreeId, request.tabId))
}

const firstTabByIdCache = new WeakMap<readonly TerminalTab[], Map<string, TerminalTab>>()
const FIRST_TAB_MAP_THRESHOLD = 8

function firstTabInWorktree(
  tabsByWorktree: AppState['tabsByWorktree'],
  worktreeId: string,
  tabId: string
): TerminalTab | undefined {
  const tabs = Object.hasOwn(tabsByWorktree, worktreeId) ? tabsByWorktree[worktreeId] : undefined
  if (!tabs) {
    return undefined
  }
  if (tabs.length <= FIRST_TAB_MAP_THRESHOLD) {
    for (const tab of tabs) {
      if (tab.id === tabId) {
        return tab
      }
    }
    return undefined
  }
  let byId = firstTabByIdCache.get(tabs)
  if (!byId) {
    byId = new Map()
    for (const tab of tabs) {
      if (!byId.has(tab.id)) {
        byId.set(tab.id, tab)
      }
    }
    firstTabByIdCache.set(tabs, byId)
  }
  return byId.get(tabId)
}

/** True when any indexed request tab's saved AI Vault title changed between `previous` and `state`. */
export function storedAiVaultTitlesChanged(
  state: AppState,
  previous: AppState,
  byTabId: ReadonlyMap<string, AiVaultTitleRequest>
): boolean {
  if (state.tabsByWorktree === previous.tabsByWorktree || byTabId.size === 0) {
    return false
  }
  const changes = readTabMapChanges(state.tabsByWorktree, previous.tabsByWorktree)
  if (changes?.kind === 'addressed') {
    for (const tabId of changes.tabIds) {
      const request = byTabId.get(tabId)
      if (!request) {
        continue
      }
      const nextTab = firstTabInWorktree(state.tabsByWorktree, request.worktreeId, tabId)
      const prevTab = firstTabInWorktree(previous.tabsByWorktree, request.worktreeId, tabId)
      if (!sessionNameSlotEqual(nextTab?.aiVaultTitle, prevTab?.aiVaultTitle)) {
        return true
      }
    }
    return false
  }
  for (const [tabId, request] of byTabId) {
    const nextTab = firstTabInWorktree(state.tabsByWorktree, request.worktreeId, tabId)
    const prevTab = firstTabInWorktree(previous.tabsByWorktree, request.worktreeId, tabId)
    if (!sessionNameSlotEqual(nextTab?.aiVaultTitle, prevTab?.aiVaultTitle)) {
      return true
    }
  }
  return false
}

export function titleRefreshInterval(
  statuses: RuntimeStatuses,
  request: AiVaultTitleRequest,
  stored: StoredTitle
): number {
  const missing =
    stored?.agent !== request.agent ||
    stored.sessionId !== request.providerSession.id ||
    !stored.title.trim() ||
    // A prompt or minted fallback is not the provider's own name; keep asking at the missing-title pace.
    stored.providerName?.kind !== 'named'
  return missing || supportsSessionTitleRefresh(statuses, request) ? 20_000 : 5 * 60_000
}

function titleKey(title: string): string {
  const folded = title.replace('[ . ] Action Required', '[ ! ] Action Required')
  return getDecorativeAgentTitleSignature(folded) ?? folded
}

function changedPaneTitleTabIds(state: AppState, previous: AppState): Iterable<string> {
  const current = state.runtimePaneTitlesByTabId ?? {}
  const prior = previous.runtimePaneTitlesByTabId ?? {}
  const changes = readRecordChanges(current, prior)
  if (!changes) {
    return []
  }
  if (changes.kind === 'addressed') {
    return changes.keys
  }
  return new Set(
    [...Object.keys(current), ...Object.keys(prior)].filter(
      (tabId) => current[tabId] !== prior[tabId]
    )
  )
}

/** Requests of every retitled pane, background split panes included; only the retitled tabs are read. */
export function changedPaneTitleRequests(
  state: AppState,
  previous: AppState,
  statuses: RuntimeStatuses
): AiVaultTitleRequest[] {
  return retitledPaneRequests(
    state,
    statuses,
    state.runtimePaneTitlesByTabId ?? {},
    previous.runtimePaneTitlesByTabId ?? {},
    changedPaneTitleTabIds(state, previous)
  )
}

export function retitledPaneRequests(
  state: AppState,
  statuses: RuntimeStatuses,
  currentTitles: AppState['runtimePaneTitlesByTabId'],
  previousTitles: AppState['runtimePaneTitlesByTabId'],
  tabIds: Iterable<string> = Object.keys(currentTitles)
): AiVaultTitleRequest[] {
  const changed: AiVaultTitleRequest[] = []
  for (const tabId of tabIds) {
    const titles = currentTitles[tabId]
    const prior = previousTitles[tabId]
    for (const rawId of new Set([...Object.keys(titles ?? {}), ...Object.keys(prior ?? {})])) {
      const id = Number(rawId)
      if (titleKey(titles?.[id] ?? '') === titleKey(prior?.[id] ?? '')) {
        continue
      }
      const mounted = findRegisteredTerminalTab(tabId)
      const leaf = mounted?.tab.getManager()?.getLeafId(id)
      if (!mounted || !leaf) {
        continue
      }
      const layout = state.terminalLayoutsByTabId[tabId]
      const background =
        layout?.root?.type === 'split' && layout.activeLeafId && layout.activeLeafId !== leaf
      const request = collectAgentPaneConversations(state, isAiVaultTitleAgent, {
        pane: { worktreeId: mounted.tab.worktreeId, paneKey: makePaneKey(tabId, leaf) },
        skipHostNamedTabs: !background
      })[0]
      if (request?.refresh && supportsSessionTitleRefresh(statuses, request)) {
        changed.push(request)
      }
    }
  }
  return changed
}
