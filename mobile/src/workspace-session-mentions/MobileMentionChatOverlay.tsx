import type { ComponentProps } from 'react'
import type { MobileSessionController } from '../session/use-mobile-session-controller'
import { MobileNativeChatOverlay } from '../session/native-chat/MobileNativeChatOverlay'
import { MobileMentionHost } from './MobileMentionHost'

export function MobileMentionChatOverlay({
  mentionRoute,
  ...props
}: Omit<ComponentProps<typeof MobileNativeChatOverlay>, 'controller'> & {
  mentionRoute: MobileSessionController
}) {
  const { client, worktreeId, activeSessionTab, connState, workspaceServer } = mentionRoute
  return (
    <MobileMentionHost
      client={client}
      worktreeId={worktreeId}
      tab={activeSessionTab}
      connected={
        connState === 'connected' && (!workspaceServer || workspaceServer.state === 'connected')
      }
    >
      <MobileNativeChatOverlay {...props} controller={mentionRoute.nativeChatController} />
    </MobileMentionHost>
  )
}
