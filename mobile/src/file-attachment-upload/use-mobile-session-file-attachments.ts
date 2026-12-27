import { triggerError, triggerSelection } from '../platform/haptics/haptics'
import type { MobileImageSource } from '../platform/media-picking/media-picker-contract'
import type { MobileSessionGroups } from '../session/mobile-session-groups'
import type { MobileNativeChatImageAttachments } from '../session/native-chat/composer/attachments/use-mobile-native-chat-image-attachments'
import { addUploadedChatImages } from './add-uploaded-chat-images'
import { useMobileFileAttachments, type MobileFileAttachments } from './use-mobile-file-attachments'

type SessionAttachmentScope = Pick<
  MobileSessionGroups,
  | 'route'
  | 'connection'
  | 'connectionRefs'
  | 'tabState'
  | 'selection'
  | 'liveInput'
  | 'feedback'
  | 'nativeChat'
  | 'accessorySelection'
>

type SessionAttachmentParts = {
  readonly agent: string | null | undefined
  readonly attachImage: (source: MobileImageSource) => Promise<void>
  readonly nativeChatImages: MobileNativeChatImageAttachments
  readonly beforeTerminalSend: (terminal: string) => Promise<boolean>
}

/** Wires the session route's state into file attachments, so the route only calls this once. */
export function useMobileSessionFileAttachments(
  scope: SessionAttachmentScope,
  parts: SessionAttachmentParts
): MobileFileAttachments {
  const { client, connState } = scope.connection
  const { activeHandle } = scope.tabState
  const { nativeChatScopeKey, nativeChatInputLeaseReady, nativeChatController } = scope.nativeChat
  const structured = scope.selection.activeSessionTab?.type === 'agent-session'
  return useMobileFileAttachments({
    client,
    worktreeId: scope.route.worktreeId,
    connState,
    agent: parts.agent,
    deviceTokenRef: scope.connectionRefs.deviceTokenRef,
    getActiveWorktreeConnectionId: scope.accessorySelection.getActiveWorktreeConnectionId,
    showToast: scope.feedback.showToast,
    onSuccess: triggerSelection,
    onError: triggerError,
    terminal: {
      activeHandle,
      canSend: scope.liveInput.canSend,
      beforeSend: parts.beforeTerminalSend,
      attachPhoto: () => void parts.attachImage('library')
    },
    chat: {
      scopeKey: nativeChatScopeKey,
      // Same gate the image chips use: a structured session needs the host, a TUI its input lease.
      enabled: structured
        ? connState === 'connected'
        : nativeChatInputLeaseReady && activeHandle !== null,
      attachPhoto: () => void parts.nativeChatImages.attachImage('library'),
      addUploadedImages: addUploadedChatImages,
      setComposerText: nativeChatController.setChatComposerText
    }
  })
}
