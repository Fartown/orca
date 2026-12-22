import type {
  AiVaultSessionTitlesArgs,
  AiVaultSessionTitlesResult
} from '../../../../../../shared/ai-vault/contracts/ai-vault-session-title'
import type { AppState } from '@/store/types'
import type { RuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import type { BoundSessionNameRequest } from '../../../../session-names/session-name-binding'
import {
  createSessionNameTabTitleProjection,
  type SessionNameTabTitleDependencies
} from '../../../../session-names/session-name-tab-title-projection'
import { createAiVaultTitleRequestTracker } from './ai-vault-tab-title-requests'
import {
  currentAiVaultTitleRequests,
  settleAiVaultTitleRequestBatches
} from './ai-vault-tab-title-batches'

import {
  aiVaultTitleRequestKey,
  changedPaneTitleRequests,
  changedTitleRefreshHosts,
  isClaudeHarnessTitle,
  retitledPaneRequests,
  storedAiVaultTitles,
  storedAiVaultTitlesChanged,
  supportsAiVaultTitleRequest,
  titleRefreshInterval,
  supportsSessionTitleRefresh
} from './ai-vault-tab-title-freshness'
import type { AiVaultTitleRequest } from './ai-vault-tab-title-requests'
import type { LivePaneRetitleListener } from '../../../../session-names/live-pane-retitles'

type SyncDependencies = SessionNameTabTitleDependencies & {
  resolveSessionTitles: (args: AiVaultSessionTitlesArgs) => Promise<AiVaultSessionTitlesResult>
  subscribe: (
    listener: (
      state: AppState,
      previous: AppState,
      statuses: RuntimeStatuses,
      previousStatuses: RuntimeStatuses
    ) => void
  ) => () => void
  readStatuses: () => RuntimeStatuses
  /** Text-only pane retitles (TRAE `/rename`) stay out of `runtimePaneTitlesByTabId`. */
  subscribeLivePaneTitles?: (listener: LivePaneRetitleListener) => () => void
  scheduleReconcile?: (callback: () => void) => () => void
  setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout> | number
  clearTimer?: (timer: ReturnType<typeof setTimeout> | number) => void
}

function scheduleMicrotask(callback: () => void): () => void {
  let cancelled = false
  queueMicrotask(() => {
    if (!cancelled) {
      callback()
    }
  })
  return () => {
    cancelled = true
  }
}

export function startAiVaultTabTitleSync(dependencies: SyncDependencies): () => void {
  const setTimer = dependencies.setTimer ?? setTimeout
  const clearTimer =
    dependencies.clearTimer ??
    ((timer: ReturnType<typeof setTimeout> | number) =>
      clearTimeout(timer as ReturnType<typeof setTimeout>))
  let refreshTimer: ReturnType<typeof setTimeout> | number | null = null
  let scanInFlight = false
  let scanAgain = false
  let scheduled = false
  let cancelScheduled: (() => void) | null = null
  let stopped = false
  let writing = false
  let firstReconcile = true
  let nameCacheChanged = false
  const lastSettledAttemptAt = new Map<string, number>()
  const dirty = new Set<string>()
  const requestsTracker = createAiVaultTitleRequestTracker()

  const currentRequests = (state = dependencies.getState()) => requestsTracker.snapshot(state)

  const whileWriting = (write: () => void): void => {
    writing = true
    try {
      write()
    } finally {
      writing = false
    }
  }
  const names = createSessionNameTabTitleProjection({
    dependencies,
    currentRequests: (state) => currentRequests(state).requests,
    rereadKeys: dirty,
    whileWriting
  })

  const resolveBatch = async (requests: BoundSessionNameRequest[]): Promise<void> => {
    const first = requests[0]!
    const result = await dependencies.resolveSessionTitles({
      executionHostScope: first.executionHostId,
      requests: requests.map((request) => ({
        agent: request.agent,
        sessionId: request.providerSession.id,
        ...(request.providerSession.transcriptPath
          ? { transcriptPath: request.providerSession.transcriptPath }
          : {})
      }))
    })
    if (stopped) {
      return
    }
    const currentByTabId = currentRequests().byTabId
    // Older hosts still name Claude sessions with harness markup such as /clear's command caveat.
    const titles = result.titles.filter((title) => !isClaudeHarnessTitle(title))
    names.writeResolved(requests, { ...result, titles }, (request) => {
      const current = currentByTabId.get(request.tabId)
      return !!current && aiVaultTitleRequestKey(current) === aiVaultTitleRequestKey(request)
    })
  }

  const reconcile = async (): Promise<void> => {
    scheduled = false
    if (stopped) {
      return
    }
    if (scanInFlight) {
      scanAgain = true
      return
    }
    if (refreshTimer !== null) {
      clearTimer(refreshTimer)
      refreshTimer = null
    }

    const requests = names.observe()
    names.projectFallbackTitles(requests)

    const state = dependencies.getState()
    const statuses = dependencies.readStatuses()
    const currentKeys = currentRequests(state).byKey
    for (const key of lastSettledAttemptAt.keys()) {
      if (!currentKeys.has(key)) {
        lastSettledAttemptAt.delete(key)
      }
    }
    for (const key of dirty) {
      if (!currentKeys.has(key)) {
        dirty.delete(key)
      }
    }
    const now = Date.now()
    // Read after the fallback pass so a just-projected slot counts as this session's title.
    const storedTitles = storedAiVaultTitles(state, requests)
    const requestsToScan = requests.filter((request) => {
      if (!supportsAiVaultTitleRequest(statuses, request)) {
        return false
      }
      const stored = storedTitles(request)
      const identityMatches =
        stored?.agent === request.agent && stored.sessionId === request.providerSession.id
      const last = lastSettledAttemptAt.get(aiVaultTitleRequestKey(request))
      // Drop a harness-markup title saved from an older host once, and re-ask.
      const savedHarnessTitle =
        identityMatches && last === undefined && isClaudeHarnessTitle(stored)
      if (savedHarnessTitle) {
        whileWriting(() => dependencies.getState().setAiVaultTabTitle(request.tabId, null))
      }
      return (
        nameCacheChanged ||
        !identityMatches ||
        savedHarnessTitle ||
        !stored?.title.trim() ||
        (firstReconcile && !stored.providerName) ||
        (request.refresh && last === undefined) ||
        // Titles saved before they carried a kind are asked for once, so a sleeping session's name can outrank its quick-command label.
        // A session-names slot (it has a source) already classifies itself through its evidence.
        (!stored?.kind && !stored?.source && last === undefined) ||
        (request.refresh &&
          (dirty.has(aiVaultTitleRequestKey(request)) ||
            now - last! >=
              titleRefreshInterval(statuses, request, stored) /
                (supportsSessionTitleRefresh(statuses, request) ? 2 : 1)))
      )
    })
    firstReconcile = false
    nameCacheChanged = false

    if (requestsToScan.length > 0) {
      scanInFlight = true
      for (const request of requestsToScan) {
        dirty.delete(aiVaultTitleRequestKey(request))
      }
      await settleAiVaultTitleRequestBatches(
        requestsToScan,
        async (batch) => {
          try {
            await resolveBatch(batch)
          } finally {
            // Failed attempts pace live refreshes without settling a missing name.
            for (const request of batch) {
              lastSettledAttemptAt.set(aiVaultTitleRequestKey(request), Date.now())
            }
          }
        },
        currentAiVaultTitleRequests(() => (stopped ? new Map() : currentRequests().byKey))
      )
      scanInFlight = false
    }

    if (scanAgain) {
      scanAgain = false
      schedule()
    } else if (!stopped) {
      const currentState = dependencies.getState()
      const currentStatuses = dependencies.readStatuses()
      const { requests: currentRequestList } = currentRequests(currentState)
      const currentStoredTitles = storedAiVaultTitles(currentState, currentRequestList)
      const delays = currentRequestList
        .filter(
          (request) => request.refresh && supportsAiVaultTitleRequest(currentStatuses, request)
        )
        .map((request) =>
          Math.max(
            0,
            (lastSettledAttemptAt.get(aiVaultTitleRequestKey(request)) ?? Date.now()) +
              titleRefreshInterval(currentStatuses, request, currentStoredTitles(request)) -
              Date.now()
          )
        )
      if (delays.length > 0) {
        refreshTimer = setTimer(schedule, Math.min(...delays))
      }
    }
  }

  function schedule(): void {
    if (scheduled || stopped) {
      return
    }
    scheduled = true
    cancelScheduled = (dependencies.scheduleReconcile ?? scheduleMicrotask)(() => {
      cancelScheduled = null
      void reconcile()
    })
  }

  const markRetitled = (state: AppState, requests: AiVaultTitleRequest[]): void => {
    for (const request of requests) {
      const key = aiVaultTitleRequestKey(request)
      const ownsTab = currentRequests(state).byKey.has(key)
      dependencies.invalidateSessionNames?.([request], !ownsTab)
      if (ownsTab) {
        dirty.add(key)
      }
    }
  }

  const unsubscribe = dependencies.subscribe((state, previous, statuses, previousStatuses) => {
    if (writing) {
      requestsTracker.sync(state)
      return
    }
    const synced = requestsTracker.sync(state)
    if (state.runtimePaneTitlesByTabId !== previous.runtimePaneTitlesByTabId) {
      markRetitled(state, changedPaneTitleRequests(state, previous, statuses))
    }
    const unresolvedLayoutChanged =
      names.hasUnresolved() &&
      (state.terminalLayoutsByTabId !== previous.terminalLayoutsByTabId ||
        state.tabsByWorktree !== previous.tabsByWorktree)
    const projectionChanged =
      synced.changed ||
      unresolvedLayoutChanged ||
      state.settings?.tabAutoGenerateTitle !== previous.settings?.tabAutoGenerateTitle
    if (projectionChanged) {
      names.projectFallbackTitles(names.observe())
    }
    if (
      dirty.size > 0 ||
      projectionChanged ||
      storedAiVaultTitlesChanged(state, previous, requestsTracker.byTabId)
    ) {
      schedule()
      return
    }
    // Why: host-status pings are frequent and usually leave capabilities alone; only schedule when
    // some host's title-refresh support flipped for an indexed conversation.
    const changedHosts = changedTitleRefreshHosts(statuses, previousStatuses)
    if (changedHosts.size > 0 && requestsTracker.hasAnyForHosts(changedHosts)) {
      schedule()
    }
  })
  const unsubscribeNames = names.subscribe({
    isStopped: () => stopped,
    onNamesChanged: () => {
      nameCacheChanged = true
      schedule()
    }
  })
  const unsubscribeLiveTitles = dependencies.subscribeLivePaneTitles?.((current, previous) => {
    const state = dependencies.getState()
    markRetitled(state, retitledPaneRequests(state, dependencies.readStatuses(), current, previous))
    if (dirty.size > 0) {
      schedule()
    }
  })
  schedule()

  return () => {
    stopped = true
    requestsTracker.clear()
    unsubscribe()
    unsubscribeNames()
    unsubscribeLiveTitles?.()
    cancelScheduled?.()
    cancelScheduled = null
    if (refreshTimer !== null) {
      clearTimer(refreshTimer)
    }
  }
}
