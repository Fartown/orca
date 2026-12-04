import { deriveGeneratedTabTitle } from '../../../../../../shared/agent-status/presentation/agent-tab-title'
import { paneOwnsTabPrompt } from '../../../../../../shared/session-names/tab-prompt-ownership'
import { generatedTitleSourceText } from '../../../../../../shared/agent-status/presentation/agent-generated-tab-title-rules'
import { isEligibleSessionNamePrompt } from '../../../../../../shared/session-names/session-name-candidate-quality'
import { sessionNameSlotSupersededByStatus } from '../../../../../../shared/session-names/runtime-host-connection-owner'
import {
  parseLegacyNumericPaneKey,
  parsePaneKey
} from '../../../../../../shared/workspace-layout/stable-pane-id'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TerminalTab } from '../../../../../../shared/workspace-layout/terminal-tab-types'
import type { AppState } from '../../../types'
import { replaceRecordEntries } from '../../../record-transitions/keyed-record-transitions'
import {
  adoptTerminalTabOwnerMetadataOnlyBuckets,
  getTerminalTabOwners
} from '../../ownership/terminal-tab-owner-index'
import { buildUpdatedPaneTitleAuthoritativeRevisions } from './renderer-owned-pane-title'

export type RuntimePaneTitleOptions = {
  alsoTabTitle?: boolean
  rawTitle?: string
  /** Set true only for renderer-inferred clears main did not observe via OSC. */
  syncRuntimeGraph?: boolean
}

export type TerminalTabTitleUpdate = {
  tabId: string
  title: string
  paneId?: number
  alsoTabTitle?: boolean
  rawTitle?: string
  syncRuntimeGraph?: boolean
}

export type GeneratedTabTitleUpdate = {
  paneKey: string
  prompt: string
  options?: { replaceExistingGeneratedTitle?: boolean }
}

export function getFallbackTabTitle(tab: TerminalTab): string {
  return (
    tab.customTitle?.trim() ||
    tab.quickCommandLabel?.trim() ||
    tab.defaultTitle?.trim() ||
    tab.title ||
    'Terminal 1'
  )
}

export function getTabIdFromPaneKey(paneKey: string): string | null {
  return parsePaneKey(paneKey)?.tabId ?? parseLegacyNumericPaneKey(paneKey)?.tabId ?? null
}

export type TitleState = Pick<
  AppState,
  | 'activeWorktreeId'
  | 'runtimePaneTitlesByTabId'
  | 'runtimePaneTitleAuthoritativeRevisionByTabId'
  | 'settings'
  | 'sortEpoch'
  | 'tabsByWorktree'
  | 'unifiedTabsByWorktree'
> &
  Partial<Pick<AppState, 'agentStatusByPaneKey' | 'terminalLayoutsByTabId'>>

export type TitlePatch = Partial<
  Pick<
    AppState,
    | 'runtimePaneTitlesByTabId'
    | 'runtimePaneTitleAuthoritativeRevisionByTabId'
    | 'sortEpoch'
    | 'tabsByWorktree'
    | 'unifiedTabsByWorktree'
  >
>

export type LiveTitleUpdates = {
  paneTitles?: Map<string, Record<number, string> | undefined>
  terminalTitles?: Map<string, string | undefined>
  tabLabels?: Map<string, string | undefined>
}

export type TitleUpdateResult = {
  patch: TitlePatch | null
  runtimeGraphChanged: boolean
  liveUpdates?: LiveTitleUpdates | null
}

export type OwnerStage = {
  tabs: TerminalTab[]
  tabsChanged: boolean
  tabIndexesById: Map<string, number[]>
  unifiedTabs: Tab[]
  unifiedTabsChanged: boolean
  unifiedIndexByTabId: Map<string, number>
}

export function getOwnerStage(
  state: TitleState,
  stages: Map<string, OwnerStage>,
  worktreeId: string
): OwnerStage {
  const existing = stages.get(worktreeId)
  if (existing) {
    return existing
  }
  const tabs = state.tabsByWorktree[worktreeId] ?? []
  const unifiedTabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  const tabIndexesById = new Map<string, number[]>()
  for (let index = 0; index < tabs.length; index += 1) {
    const tabId = tabs[index].id
    const indexes = tabIndexesById.get(tabId)
    if (indexes) {
      indexes.push(index)
    } else {
      tabIndexesById.set(tabId, [index])
    }
  }
  const unifiedIndexByTabId = new Map<string, number>()
  for (let index = 0; index < unifiedTabs.length; index += 1) {
    const tab = unifiedTabs[index]
    if (tab.contentType === 'terminal' && !unifiedIndexByTabId.has(tab.entityId)) {
      unifiedIndexByTabId.set(tab.entityId, index)
    }
  }
  const stage: OwnerStage = {
    tabs,
    tabsChanged: false,
    tabIndexesById,
    unifiedTabs,
    unifiedTabsChanged: false,
    unifiedIndexByTabId
  }
  stages.set(worktreeId, stage)
  return stage
}

export function updateStageTabs(
  stage: OwnerStage,
  indexes: readonly number[],
  update: (tab: TerminalTab) => TerminalTab
): void {
  if (!stage.tabsChanged) {
    stage.tabs = [...stage.tabs]
    stage.tabsChanged = true
  }
  for (const index of indexes) {
    stage.tabs[index] = update(stage.tabs[index])
  }
}

export function updateStageUnifiedLabel(
  stage: OwnerStage,
  tabId: string,
  key: 'generatedLabel' | 'label',
  value: string
): void {
  const index = stage.unifiedIndexByTabId.get(tabId)
  if (index === undefined || stage.unifiedTabs[index]?.[key] === value) {
    return
  }
  if (!stage.unifiedTabsChanged) {
    stage.unifiedTabs = [...stage.unifiedTabs]
    stage.unifiedTabsChanged = true
  }
  stage.unifiedTabs[index] = { ...stage.unifiedTabs[index], [key]: value }
}

export function isTabGeneratedTitleBlockedByExisting(
  state: Pick<TitleState, 'agentStatusByPaneKey'>,
  currentTab: TerminalTab,
  paneKey: string,
  prompt: string,
  replaceExisting?: boolean
): boolean {
  if (replaceExisting === true) {
    return false
  }
  const live = state.agentStatusByPaneKey?.get(paneKey)
  const superseded = Boolean(
    live &&
    (live.prompt === prompt || generatedTitleSourceText(live) === prompt) &&
    sessionNameSlotSupersededByStatus(currentTab.aiVaultTitle, live)
  )
  if (superseded) {
    return false
  }
  const existing =
    currentTab.generatedTitle?.trim() || currentTab.aiVaultTitle?.generatedTitle?.trim()
  return isEligibleSessionNamePrompt(existing ?? '')
}

export function stageGeneratedTabTitleUpdates(
  state: TitleState,
  stages: Map<string, OwnerStage>,
  updates: readonly GeneratedTabTitleUpdate[]
): void {
  const ownerByTabId = getTerminalTabOwners(state.tabsByWorktree)
  for (const { paneKey, prompt, options } of updates) {
    const tabId = getTabIdFromPaneKey(paneKey)
    const ownerWorktreeId = tabId ? ownerByTabId.get(tabId) : undefined
    if (
      !tabId ||
      !ownerWorktreeId ||
      !prompt ||
      !paneOwnsTabPrompt(state.terminalLayoutsByTabId?.[tabId], paneKey)
    ) {
      continue
    }
    const stage = getOwnerStage(state, stages, ownerWorktreeId)
    const tabIndexes = stage.tabIndexesById.get(tabId)
    const currentTab = tabIndexes ? stage.tabs[tabIndexes[0]] : undefined
    // Fork (session-names): protected titles stay separate candidates, so the task title is still recorded.
    if (!currentTab || !tabIndexes || currentTab.sessionTitleFromHost) {
      continue
    }
    if (
      isTabGeneratedTitleBlockedByExisting(
        state,
        currentTab,
        paneKey,
        prompt,
        options?.replaceExistingGeneratedTitle
      )
    ) {
      continue
    }
    const existingGeneratedTitle = currentTab.generatedTitle?.trim()
    const generatedTitle = deriveGeneratedTabTitle(prompt)
    if (!generatedTitle || existingGeneratedTitle === generatedTitle) {
      continue
    }
    const live = state.agentStatusByPaneKey?.get(paneKey)
    const generatedTitleOwner =
      live &&
      live.restoredUnconfirmed !== true &&
      live.providerSession?.id &&
      live.agentType &&
      live.agentType !== 'unknown'
        ? { agent: live.agentType, sessionId: live.providerSession.id }
        : undefined
    updateStageTabs(stage, tabIndexes, (tab) => ({
      ...tab,
      generatedTitle,
      generatedTitleOwner
    }))
    updateStageUnifiedLabel(stage, tabId, 'generatedLabel', generatedTitle)
  }
}

export function finishTitleStages(
  state: TitleState,
  stages: Map<string, OwnerStage>,
  applyBuckets: (
    patch: TitlePatch,
    stageEntries: readonly [string, OwnerStage][],
    tabsChanged: boolean,
    unifiedTabsChanged: boolean
  ) => void,
  options: {
    stagedPaneTitlesByTabId?: Map<string, Record<number, string>> | null
    paneTitleAuthoritativeWritesByTabId?: Map<string, Map<number, boolean>> | null
    sortEpochIncrement?: number
    runtimeGraphChanged?: boolean
    liveUpdates?: LiveTitleUpdates | null
  } = {}
): TitleUpdateResult {
  const {
    stagedPaneTitlesByTabId = null,
    paneTitleAuthoritativeWritesByTabId = null,
    sortEpochIncrement = 0,
    liveUpdates = null
  } = options
  const tabsChanged = [...stages.values()].some((stage) => stage.tabsChanged)
  const unifiedTabsChanged = [...stages.values()].some((stage) => stage.unifiedTabsChanged)
  const paneTitlesChanged = stagedPaneTitlesByTabId !== null && stagedPaneTitlesByTabId.size > 0
  if (!tabsChanged && !unifiedTabsChanged && !paneTitlesChanged) {
    return {
      patch: null,
      runtimeGraphChanged: false,
      ...(liveUpdates ? { liveUpdates } : {})
    }
  }
  const patch: TitlePatch = {}
  const stageEntries = [...stages]
  if (paneTitlesChanged && stagedPaneTitlesByTabId) {
    const nextAuthoritativeRevisions = buildUpdatedPaneTitleAuthoritativeRevisions(
      state.runtimePaneTitleAuthoritativeRevisionByTabId,
      paneTitleAuthoritativeWritesByTabId
    )
    if (nextAuthoritativeRevisions) {
      patch.runtimePaneTitleAuthoritativeRevisionByTabId = nextAuthoritativeRevisions
    }
    patch.runtimePaneTitlesByTabId = replaceRecordEntries(
      state.runtimePaneTitlesByTabId,
      stagedPaneTitlesByTabId.entries()
    )
  }
  applyBuckets(patch, stageEntries, tabsChanged, unifiedTabsChanged)
  if (sortEpochIncrement > 0) {
    patch.sortEpoch = state.sortEpoch + sortEpochIncrement
  }
  if (patch.tabsByWorktree) {
    adoptTerminalTabOwnerMetadataOnlyBuckets(
      state.tabsByWorktree,
      patch.tabsByWorktree,
      stages.keys()
    )
  }
  return {
    patch,
    runtimeGraphChanged: options.runtimeGraphChanged ?? tabsChanged,
    ...(liveUpdates ? { liveUpdates } : {})
  }
}
