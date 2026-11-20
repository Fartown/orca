import { useEffect, useState } from 'react'
import type { LocalTaskLinks } from '../../../src/shared/local-tasks/local-task-link-types'
import type { RpcClient } from '../transport/rpc-client'
import { worktreeCatalogRead } from '../worktree/worktree-catalog-operations'
import { WORKTREE_PS_FULL_LIMIT } from '../worktree/worktree-catalog-snapshot-client'
import { localTaskPaneRows, type LocalTaskPaneRows } from './local-task-card-session-rows'

const NONE: LocalTaskPaneRows = new Map()

/**
 * The library host's open panes, so task cards can name their sessions. Read once per set of
 * linked sessions while the host is in contact (shared in flight with the page's workspace list
 * under `key`); a new link or contact coming back reads again. Nothing retries or polls.
 */
export function useLocalTaskPaneRows(args: {
  client: RpcClient | null
  key: string
  links: LocalTaskLinks
  open: boolean
}): LocalTaskPaneRows {
  const { client, key, open } = args
  const subject =
    args.links.sessions.length > 0
      ? args.links.sessions
          .map((link) => `${link.id}:${link.paneKey ?? link.sessionId ?? link.tabId ?? ''}`)
          .sort()
          .join('\u0000')
      : null
  const [read, setRead] = useState<{
    client: RpcClient
    subject: string
    rows: LocalTaskPaneRows
  } | null>(null)
  useEffect(() => {
    if (!open || !client || subject === null) {
      return
    }
    let current = true
    worktreeCatalogRead
      .requestSingleFlight(client, key, { limit: WORKTREE_PS_FULL_LIMIT })
      .then((reply) => {
        const catalog = worktreeCatalogRead.interpret(reply)
        if (current && catalog.accepted) {
          setRead({ client, subject, rows: localTaskPaneRows(catalog.value) })
        }
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [client, key, subject, open])
  return read?.client === client ? read.rows : NONE
}
