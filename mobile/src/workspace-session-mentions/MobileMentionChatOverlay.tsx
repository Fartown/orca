import { useMemo, type ComponentProps } from 'react'
import type { MobileSessionGroups } from '../session/mobile-session-groups'
import { MobileNativeChatOverlay } from '../session/native-chat/MobileNativeChatOverlayVisibility'
import { ComposerFileSearchContext } from './use-composer-file-search'
import { MobileMentionHost } from './MobileMentionHost'

export function MobileMentionChatOverlay({
  mentionRoute,
  ...props
}: Omit<ComponentProps<typeof MobileNativeChatOverlay>, 'controller'> & {
  mentionRoute: Pick<MobileSessionGroups, 'route' | 'connection' | 'selection' | 'nativeChat'>
}) {
  const { client, connState, workspaceServer } = mentionRoute.connection
  const { worktreeId } = mentionRoute.route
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
        tab={mentionRoute.selection.activeSessionTab}
        connected={connected}
      >
        <MobileNativeChatOverlay
          {...props}
          controller={mentionRoute.nativeChat.nativeChatController}
        />
      </MobileMentionHost>
    </ComposerFileSearchContext>
  )
}
