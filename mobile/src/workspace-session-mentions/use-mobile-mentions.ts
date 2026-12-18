import { useContext, useEffect, useState } from 'react'
import type { MentionCandidate } from '../../../src/shared/workspace-session-mentions/contracts'
import { mobileStructuredSessionStatusFeed } from '../session/native-chat/agent-session/mobile-structured-session-status-feed'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { subscribeSharedClientEvents } from '../transport/connection/shared-client-events'
import { MobileMentionHostContext, type MentionHost } from './MobileMentionHost'
import { listMentions } from './mention-rpc'
import { useMobileMentionView } from './use-mobile-mention-view'

const connectedRequest = { failWhenDisconnected: true, budgetSpansConnect: true, timeoutMs: 15_000 }

type CatalogRead = { host: MentionHost; revision: number }
export function useMobileMentions(scope: string | null) {
  const currentHost = useContext(MobileMentionHostContext)
  const host = scope ? currentHost : null
  const view = useMobileMentionView(host)
  const source = view.source
  const t = useMobileTranslation()
  const [opened, setOpened] = useState(false)
  const [directory, setDirectory] = useState<(CatalogRead & { values: MentionCandidate[] }) | null>(
    null
  )
  const [readError, setReadError] = useState<CatalogRead | null>(null)
  const [catalogRevision, refreshCatalog] = useState(0)
  const online = source ? host?.client : null

  useEffect(() => {
    if (!online || !opened) {
      return
    }
    return subscribeSharedClientEvents(online, (event) => {
      if (
        event.type === 'agentListChanged' ||
        event.type === 'worktreeRowsChanged' ||
        event.type === 'sidebarInputsChanged' ||
        (event.type === 'ready' && 'replayed' in event && event.replayed)
      ) {
        refreshCatalog((n) => n + 1)
      }
    })
  }, [online, opened])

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

  const candidates =
    directory?.host === host && directory?.revision === catalogRevision
      ? directory.values
      : undefined
  const directoryFailed =
    !!readError && readError.host === host && readError.revision === catalogRevision
  return {
    enabled: !!host,
    placeholder: (hasBots: boolean) =>
      !host
        ? t('chat.composer.askAnything', 'Ask anything')
        : host.supported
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
    opened: setOpened
  }
}
export type MobileMentions = ReturnType<typeof useMobileMentions>
