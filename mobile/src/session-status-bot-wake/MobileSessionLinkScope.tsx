// An agent's `[words](orca_session_id:<id>[@<server>])` in a chat or an item opens that session on the phone.
import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import {
  isSessionLinkTarget,
  parseSessionLink
} from '../../../src/shared/session-status-bot-wake/session-link'
import { useRouteHandoff } from '../navigation/route-handoff'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import type { MobileSessionGroups } from '../session/mobile-session-groups'
import { useOpenMobileSession } from '../session/use-open-mobile-session'
import { openMobileSessionLink } from './open-mobile-session-link'
import {
  MobileSessionLinkOpenContext,
  type OpenSessionLink
} from './mobile-session-link-open-context'

type LinkController = Pick<MobileSessionGroups, 'connection' | 'route' | 'feedback'>

/** This session screen's opener; a page drawn outside the screen's tree provides it again. */
export function useMobileSessionLinkOpen({
  connection: { client },
  route: { hostId },
  feedback: { showToast }
}: LinkController): OpenSessionLink {
  const executionHost = useWorkspaceExecutionHost()
  const open = useOpenMobileSession()
  const { push: openRoom } = useRouteHandoff()
  const latest = { client, hostId, executionHost, open, openRoom, showToast }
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
