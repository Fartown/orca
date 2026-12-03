import { hasSavedMobileMentionRequest } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-persistence'
import { botMentionsAt } from '../../../src/shared/bots/bot-mention-context'
import { useCallback, useContext, useEffect, useState } from 'react'
import type {
  MentionCandidate,
  MentionMessage
} from '../../../src/shared/workspace-session-mentions/contracts'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { randomV4Uuid } from '../platform/random-v4-uuid'
import { subscribeSharedClientEvents } from '../transport/connection/shared-client-events'
import { mobileMentionDrafts } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-store'
import { MobileMentionHostContext, type MentionHost } from './MobileMentionHost'
import { listMentions, mentionHistory, submitMention } from './mention-rpc'
import type { MobileMentionDraft } from './mention-draft'

const connectedRequest = { failWhenDisconnected: true, budgetSpansConnect: true, timeoutMs: 15_000 }

type Snapshot<T> = { host: MentionHost; values: T[] }
export function useMobileMentions(scope: string | null) {
  const currentHost = useContext(MobileMentionHostContext)
  const host = scope ? currentHost : null
  const draft = mobileMentionDrafts.useDraft(scope)
  const t = useMobileTranslation()
  const [opened, setOpened] = useState(false)
  const [directory, setDirectory] = useState<Snapshot<MentionCandidate> | null>(null)
  const [history, setHistory] = useState<Snapshot<MentionMessage> | null>(null)
  const [error, setError] = useState<{ scope: string; message: string } | null>(null)
  const [historyError, setHistoryError] = useState<MentionHost | null>(null)
  const [readError, setReadError] = useState<MentionHost | null>(null)
  const [mailRevision, refreshMail] = useState(0)
  const [catalogRevision, refreshCatalog] = useState(0)
  const online = host?.connected && host.supported ? host.client : null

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
        (event.type === 'worktreeRowsChanged' || event.type === 'sidebarInputsChanged') &&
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
    if (!online || !host || !opened) {
      setDirectory(null)
      setReadError(null)
      return
    }
    let current = true
    void listMentions
      .request(online, { source: host.source }, connectedRequest)
      .then((response) => {
        if (current) {
          const { candidates } = listMentions.interpret(response)
          setDirectory({ host, values: candidates })
          setReadError(null)
        }
      })
      .catch(() => {
        if (current) {
          setReadError(host)
        }
      })
    return () => {
      current = false
    }
  }, [online, host, opened, catalogRevision])

  useEffect(() => {
    if (!online || !host || !scope) {
      return
    }
    let current = true
    void mentionHistory
      .request(online, { source: host.source }, connectedRequest)
      .then((response) => {
        if (!current) {
          return
        }
        const { messages } = mentionHistory.interpret(response)
        setHistory({ host, values: messages })
        setHistoryError(null)
        for (const row of messages) {
          if (row.direction === 'outgoing' && row.requestId) {
            mobileMentionDrafts.settle(scope, row.requestId)
          }
        }
      })
      .catch(() => {
        if (current) {
          setHistoryError(host)
        }
      })
    return () => {
      current = false
    }
  }, [online, host, scope, mailRevision])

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
    if (
      attachmentCount ||
      command ||
      botMentionsAt(text).length ||
      !text.trim() ||
      text.trimStart().startsWith('/')
    ) {
      return report(
        t('workspaceMentions.textOnly', 'Send plain text without attachments or commands.')
      )
    }
    if (!online || !host || online.getState() !== 'connected') {
      return report(
        t('workspaceMentions.unavailable', 'This host cannot receive session messages right now.')
      )
    }
    if (draft.pending && draft.pending.text !== text) {
      return report(
        t(
          'workspaceMentions.pendingEdit',
          'Check the previous delivery before sending edited text.'
        )
      )
    }
    const pending = draft.pending ?? { requestId: randomV4Uuid(), text }
    mobileMentionDrafts.set(scope, { ...draft, pending })
    setError(null)
    if (!(await hasSavedMobileMentionRequest(scope, pending.requestId).catch(() => false))) {
      mobileMentionDrafts.settle(scope, pending.requestId, true)
      return report(
        t('workspaceMentions.draftFailed', 'Could not save the draft. Try sending again.')
      )
    }
    try {
      const response = await submitMention.request(
        online,
        {
          source: host.source,
          requestId: pending.requestId,
          action: { ...draft.target, body: text.trim() }
        },
        connectedRequest
      )
      if (
        !response.ok &&
        /workspace_mention_(recipient_changed|source_changed|unknown_message)/.test(
          response.error.message
        )
      ) {
        mobileMentionDrafts.settle(scope, pending.requestId, true)
        return report(
          t('workspaceMentions.reselect', 'The session changed. Select the recipient again.')
        )
      }
      if (
        !response.ok &&
        ['invalid_params', 'invalid_request', 'permission_denied', 'method_not_found'].includes(
          response.error.code
        )
      ) {
        mobileMentionDrafts.settle(scope, pending.requestId, true)
        return report(
          t('workspaceMentions.unavailable', 'This host cannot receive session messages right now.')
        )
      }
      submitMention.interpret(response)
      mobileMentionDrafts.settle(scope, pending.requestId)
      refreshMail((n) => n + 1)
      return true
    } catch {
      refreshMail((n) => n + 1)
      return false
    }
  }
  const candidates = directory?.host === host ? directory?.values : undefined
  const messages = history?.host === host ? history?.values : undefined
  return {
    enabled: !!host,
    placeholder: (hasBots: boolean) =>
      host?.supported
        ? t(
            'workspaceMentions.placeholder',
            'Ask anything, @ to mention sessions or files, / for commands'
          )
        : hasBots
          ? t(
              'bots.chat.mentionPlaceholder',
              'Ask anything, @ to mention bots or files, / for commands'
            )
          : t('chat.composer.placeholder', 'Ask anything, @ to mention files, / for commands'),
    host,
    candidates,
    failed: !!host && readError === host,
    messages,
    error:
      (error?.scope === scope ? error?.message : null) ??
      (historyError && historyError === host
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
