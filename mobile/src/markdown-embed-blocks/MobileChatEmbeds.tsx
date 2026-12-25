import { useMemo, type ReactNode } from 'react'
import {
  MobileNativeChatVisualContext,
  type MobileNativeChatVisualRender
} from '../session/native-chat/visual/mobile-native-chat-visual-context'
import type { MobileNativeChatImageSource } from '../session/native-chat/visual/mobile-native-chat-image-preview'
import type { ConnectionState } from '../transport/connection/connection-state'
import { MobileEmbedDocumentContext } from './mobile-embed-document'

/** Lets the messages of a chat run pages, and show what is in the files of its workspace. */
export function MobileChatEmbeds({
  visuals,
  imageSource,
  connState,
  children
}: {
  visuals: MobileNativeChatVisualRender | null
  imageSource: MobileNativeChatImageSource | undefined
  connState: ConnectionState
  children: ReactNode
}) {
  const client = imageSource?.client ?? null
  const worktreeId = imageSource?.worktreeId ?? ''
  const connected = connState === 'connected'
  const embedDocument = useMemo(
    () => ({ client, connected, worktreeId, path: '' }),
    [client, connected, worktreeId]
  )
  return (
    <MobileNativeChatVisualContext.Provider value={visuals}>
      <MobileEmbedDocumentContext value={embedDocument}>{children}</MobileEmbedDocumentContext>
    </MobileNativeChatVisualContext.Provider>
  )
}
