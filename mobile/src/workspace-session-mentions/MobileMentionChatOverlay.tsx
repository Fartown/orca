import { useMemo, type ComponentProps } from 'react'
import type { MobileSessionController } from '../session/use-mobile-session-controller'
import { MobileNativeChatOverlay } from '../session/native-chat/MobileNativeChatOverlayVisibility'
import { ComposerFileSearchContext } from './use-composer-file-search'
import { MobileMentionHost } from './MobileMentionHost'

export function MobileMentionChatOverlay({
  mentionRoute,
  ...props
}: Omit<ComponentProps<typeof MobileNativeChatOverlay>, 'controller'> & {
  mentionRoute: MobileSessionController
}) {
  const { client, worktreeId, activeSessionTab, connState, workspaceServer } = mentionRoute
  const connected =
    connState === 'connected' && (!workspaceServer || workspaceServer.state === 'connected')
  const fileHost = useMemo(
    () => ({ client: connected ? client : null, worktreeId }),
    [client, connected, worktreeId]
  )
  return (
    <ComposerFileSearchContext value={fileHost}>
      <MobileMentionHost
        client={client}
        worktreeId={worktreeId}
        tab={activeSessionTab}
        connected={connected}
      >
        <MobileNativeChatOverlay {...props} controller={mentionRoute.nativeChatController} />
      </MobileMentionHost>
    </ComposerFileSearchContext>
  )
}
