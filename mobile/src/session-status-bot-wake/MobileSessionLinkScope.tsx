// An agent's `[words](orca_session_id:<id>[@<server>])` in a chat or an item opens that session on the phone.
import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react'
import {
  isSessionLinkTarget,
  parseSessionLink
} from '../../../src/shared/session-status-bot-wake/session-link'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import type { MobileSessionController } from '../session/use-mobile-session-controller'
import { useOpenMobileSession } from '../session/use-open-mobile-session'
import { openMobileSessionLink } from './open-mobile-session-link'

type OpenSessionLink = (target: string) => boolean

/** Opens a link target that names a session and says so; undefined outside a session screen. */
export const MobileSessionLinkOpenContext = createContext<OpenSessionLink | undefined>(undefined)

type LinkController = Pick<MobileSessionController, 'client' | 'hostId' | 'showToast'>

/** This session screen's opener; a page drawn outside the screen's tree provides it again. */
export function useMobileSessionLinkOpen({
  client,
  hostId,
  showToast
}: LinkController): OpenSessionLink {
  const executionHost = useWorkspaceExecutionHost()
  const open = useOpenMobileSession()
  const latest = { client, hostId, executionHost, open, showToast }
  const scope = useRef(latest)
  useEffect(() => {
    scope.current = latest
  })
  return useCallback<OpenSessionLink>((target) => {
    if (!isSessionLinkTarget(target)) {
      return false
    }
    const link = parseSessionLink(target)
    // A mistyped session link opens nothing rather than a file of that name.
    if (link && scope.current.hostId) {
      void openMobileSessionLink(link, { ...scope.current, hostId: scope.current.hostId })
    }
    return true
  }, [])
}

export function MobileSessionLinkScope({
  controller,
  children
}: {
  controller: LinkController
  children: ReactNode
}): React.JSX.Element {
  const openLink = useMobileSessionLinkOpen(controller)
  return <MobileSessionLinkOpenContext value={openLink}>{children}</MobileSessionLinkOpenContext>
}

type OpenFile = (pathText: string) => void

/** A chat's file opener that first lets a session link open its session: link targets with no web scheme arrive as file paths. */
export function useSessionLinkAwareOpenFile(openFile: OpenFile | undefined): OpenFile | undefined {
  const openLink = useContext(MobileSessionLinkOpenContext)
  const aware = useCallback<OpenFile>(
    (pathText) => {
      if (!openLink?.(pathText)) {
        openFile?.(pathText)
      }
    },
    [openLink, openFile]
  )
  // A surface that opens no files keeps its paths plain.
  return openLink && openFile ? aware : openFile
}
