import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import { documentsToKeep, KeptDocumentContext } from './kept-documents'
import { MobileKeptView } from './MobileKeptView'

// Goes along with it because the file that uses both is at its line limit.
export { MarkdownReader } from '../files/session-documents/MobileSessionMarkdownReader'

type Tab = { id: string }

/**
 * Draws what a session shows of its tab. The last documents with something in them that would start
 * over stay as they are while the reader looks at other tabs, and go when theirs is closed.
 */
export function MobileKeptDocuments({
  session: { hostId, worktreeId, sessionTabs, activeMarkdownTab },
  children
}: {
  session: {
    hostId: string
    worktreeId: string
    sessionTabs: readonly Tab[]
    activeMarkdownTab: Tab | null
  }
  children: ReactNode
}) {
  // One screen goes from workspace to workspace, and the same tab in another is another document.
  const workspace = JSON.stringify([hostId, useWorkspaceExecutionHost(), worktreeId])
  const [mounted, setMounted] = useState<readonly string[]>([])
  const [worth, setWorth] = useState<ReadonlySet<string>>(new Set())
  const shown = activeMarkdownTab && workspace + activeMarkdownTab.id
  const next = documentsToKeep(mounted, {
    shown,
    worth,
    open: sessionTabs.map(({ id }) => workspace + id)
  })
  if (next !== mounted) {
    setMounted(next)
  }
  const keep = useCallback((id: string, isWorth: boolean) => {
    setWorth((now) => {
      if (now.has(id) === isWorth) {
        return now
      }
      const changed = new Set(now)
      if (isWorth) {
        changed.add(id)
      } else {
        changed.delete(id)
      }
      return changed
    })
  }, [])
  return (
    <>
      {/* Always in the same order: a frame that is moved in the document loads anew. */}
      {Array.from(next)
        .sort()
        .map((id) => (
          <KeptDocument key={id} id={id} shown={id === shown} onKeep={keep}>
            {id === shown ? children : null}
          </KeptDocument>
        ))}
      {shown === null ? children : null}
    </>
  )
}

function KeptDocument({
  id,
  shown,
  onKeep,
  children
}: {
  id: string
  shown: boolean
  onKeep: (id: string, isWorth: boolean) => void
  children: ReactNode
}) {
  const place = useMemo(
    () => ({ isShown: shown, keep: (isWorth: boolean) => onKeep(id, isWorth) }),
    [id, onKeep, shown]
  )
  return (
    <KeptDocumentContext value={place}>
      <MobileKeptView shown={shown}>{children}</MobileKeptView>
    </KeptDocumentContext>
  )
}
