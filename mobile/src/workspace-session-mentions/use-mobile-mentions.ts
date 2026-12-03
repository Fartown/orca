import { hasSavedMobileMentionRequest } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-persistence'
import { botMentionsAt } from '../../../src/shared/bots/bot-mention-context'
import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { MentionCandidate } from '../../../src/shared/workspace-session-mentions/contracts'
import { mobileStructuredSessionStatusFeed } from '../session/native-chat/agent-session/mobile-structured-session-status-feed'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { randomV4Uuid } from '../platform/random-v4-uuid'
import { subscribeSharedClientEvents } from '../transport/connection/shared-client-events'
import {
  mobileMentionDrafts,
  readMobileNativeChatDraftEditGeneration
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-store'
import { MobileMentionHostContext, type MentionHost } from './MobileMentionHost'
import { listMentions, mentionHistory, submitMention } from './mention-rpc'
import { createMentionHistoryPager } from '../../../src/shared/workspace-session-mentions/history-pages'
import { useMobileMentionView } from './use-mobile-mention-view'
import type { MobileMentionDraft } from './mention-draft'

const connectedRequest = { failWhenDisconnected: true, budgetSpansConnect: true, timeoutMs: 15_000 }

type CatalogRead = { host: MentionHost; revision: number }
export function useMobileMentions(scope: string | null) {
  const currentHost = useContext(MobileMentionHostContext)
  const host = scope ? currentHost : null
  const view = useMobileMentionView(host)
  const source = view.source
  const draft = mobileMentionDrafts.useDraft(scope)
  const t = useMobileTranslation()
  const previousDelivered = t(
    'workspaceMentions.pendingEdit',
    'The previous text was delivered. Your edited draft is ready to send.'
  )
  const [opened, setOpened] = useState(false)
  const [directory, setDirectory] = useState<(CatalogRead & { values: MentionCandidate[] }) | null>(
    null
  )
  const [error, setError] = useState<{ scope: string; message: string } | null>(null)
  const [readError, setReadError] = useState<CatalogRead | null>(null)
  const [mailRevision, refreshMail] = useState(0)
  const [catalogRevision, refreshCatalog] = useState(0)
  const online = source ? host?.client : null

  useEffect(() => {
    if (!online || !host) {
      return
    }
    return subscribeSharedClientEvents(online, (event) => {
      if (
        event.type === 'workspaceMentionsChanged' &&
        event.worktreeId === host.source.worktreeId
      ) {
        refreshMail((n) => n + 1)
      }
      if (
        (event.type === 'agentListChanged' ||
          event.type === 'worktreeRowsChanged' ||
          event.type === 'sidebarInputsChanged') &&
        opened
      ) {
        refreshCatalog((n) => n + 1)
      }
      if (event.type === 'ready' && 'replayed' in event && event.replayed) {
        refreshMail((n) => n + 1)
        if (opened) {
          refreshCatalog((n) => n + 1)
        }
      }
    })
  }, [online, host, opened])

  useEffect(() => {
    if (!opened || online?.getState() !== 'connected') {
      return
    }
    const feed = mobileStructuredSessionStatusFeed(online)
    let names = feed.getNamingSnapshot()
    return feed.subscribe(() => {
      const next = feed.getNamingSnapshot()
      if (next !== names) {
        names = next
        refreshCatalog((n) => n + 1)
      }
    })
  }, [online, opened])

  useEffect(() => {
    if (!online || !host || !source || !opened) {
      setDirectory(null)
      setReadError(null)
      return
    }
    let current = true
    void listMentions
      .request(online, { source }, connectedRequest)
      .then((response) => {
        if (current) {
          const { candidates } = listMentions.interpret(response)
          setDirectory({ host, revision: catalogRevision, values: candidates })
          setReadError(null)
        }
      })
      .catch(() => {
        if (current) {
          setReadError({ host, revision: catalogRevision })
        }
      })
    return () => {
      current = false
    }
  }, [online, host, source, opened, catalogRevision])

  const pager = useMemo(
    () =>
      createMentionHistoryPager(async (before) => {
        if (!online || !source || !scope || online.getState() !== 'connected') {
          throw new Error('workspace_mention_source_changed')
        }
        const pending = before ? undefined : mobileMentionDrafts.pending(scope)
        const response = await mentionHistory.request(
          online,
          {
            source,
            before,
            requestId: pending?.requestId,
            expectedBody: pending?.revised ? pending.text.trim() : undefined
          },
          connectedRequest
        )
        const page = mentionHistory.interpret(response)
        if (
          pending &&
          page.storedRequestId === pending.requestId &&
          (!pending.revised || page.storedBodyMatches !== undefined)
        ) {
          const differs = page.storedBodyMatches === false
          if (mobileMentionDrafts.settle(scope, pending, differs) && differs) {
            setError({ scope, message: previousDelivered })
          }
        }
        return page
      }),
    [online, source, scope, previousDelivered]
  )
  const history = useSyncExternalStore(pager.subscribe, pager.snapshot, pager.snapshot)
  useEffect(() => {
    if (online && source && scope) {
      void pager.refresh()
    }
  }, [online, source, scope, pager, mailRevision])

  const select = useCallback(
    (next?: MobileMentionDraft) => {
      if (scope) {
        mobileMentionDrafts.set(scope, next)
        setError(null)
      }
    },
    [scope]
  )

  const send = async (text: string, attachmentCount: number, command: boolean) => {
    if (!draft || !scope) {
      return false
    }
    const report = (message: string) => {
      setError({ scope, message })
      return false
    }
    if (attachmentCount || command || botMentionsAt(text).length || !text.trim()) {
      return report(
        t('workspaceMentions.textOnly', 'Send plain text without attachments or commands.')
      )
    }
    if (!online || !source || online.getState() !== 'connected') {
      return report(
        t('workspaceMentions.unavailable', 'This host cannot receive session messages right now.')
      )
    }
    const previous = draft.pending
    const pending = {
      requestId: previous?.requestId ?? randomV4Uuid(),
      text,
      generation: readMobileNativeChatDraftEditGeneration(scope),
      ...(previous && (previous.revised || previous.text !== text) && { revised: true as const })
    }
    mobileMentionDrafts.set(scope, { ...draft, pending })
    setError(null)
    const refuse = (message: string, restorePrevious = true) =>
      mobileMentionDrafts.settle(scope, pending, true, restorePrevious ? previous : undefined) &&
      report(message)
    if (!(await hasSavedMobileMentionRequest(scope, pending).catch(() => false))) {
      return refuse(
        t('workspaceMentions.draftFailed', 'Could not save the draft. Try sending again.')
      )
    }
    try {
      const response = await submitMention.request(
        online,
        {
          source,
          requestId: pending.requestId,
          action: { ...draft.target, body: text.trim() }
        },
        connectedRequest
      )
      if (!response.ok && response.error.message.includes('workspace_mention_request_mismatch')) {
        refreshMail((n) => n + 1)
        return refuse(previousDelivered, false)
      }
      if (
        !response.ok &&
        /workspace_mention_(recipient_changed|source_changed|unknown_message)/.test(
          response.error.message
        )
      ) {
        return refuse(
          t('workspaceMentions.reselect', 'The session changed. Select the recipient again.')
        )
      }
      if (
        !response.ok &&
        ['invalid_params', 'invalid_request', 'permission_denied', 'method_not_found'].includes(
          response.error.code
        )
      ) {
        return refuse(
          t('workspaceMentions.unavailable', 'This host cannot receive session messages right now.')
        )
      }
      submitMention.interpret(response)
      mobileMentionDrafts.settle(scope, pending)
      refreshMail((n) => n + 1)
      return true
    } catch {
      refreshMail((n) => n + 1)
      return false
    }
  }
  const candidates =
    directory?.host === host && directory?.revision === catalogRevision
      ? directory.values
      : undefined
  const directoryFailed =
    !!readError && readError.host === host && readError.revision === catalogRevision
  const messages = history.messages
  return {
    enabled: !!host,
    placeholder: (hasBots: boolean) =>
      host?.supported
        ? t(
            'workspaceMentions.placeholder',
            'Ask anything, @ for files or bots, # for sessions, / for commands'
          )
        : hasBots
          ? t(
              'bots.chat.mentionPlaceholder',
              'Ask anything, @ to mention bots or files, / for commands'
            )
          : t('chat.composer.placeholder', 'Ask anything, @ to mention files, / for commands'),
    host,
    candidates,
    directoryPending:
      opened &&
      !!host?.connected &&
      host.supported &&
      !candidates &&
      !view.failed &&
      !directoryFailed,
    failed: view.failed || directoryFailed,
    nextBefore: history.nextBefore,
    loadingEarlier: history.loadingEarlier,
    loadEarlier: pager.loadEarlier,
    messages,
    error:
      (error?.scope === scope ? error?.message : null) ??
      (history.failed
        ? t('workspaceMentions.historyFailed', 'Could not load session messages.')
        : null),
    draft,
    opened: setOpened,
    select,
    send,
    check: () => refreshMail((n) => n + 1)
  }
}
export type MobileMentions = ReturnType<typeof useMobileMentions>
