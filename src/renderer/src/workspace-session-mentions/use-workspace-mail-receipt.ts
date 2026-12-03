import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import type { NativeChatComposerInput } from '@/components/native-chat/composer/editor/native-chat-composer-input'
import {
  isNativeChatComposerDraftUnsaved,
  clearNativeChatComposerDraftIfUnchanged,
  readNativeChatComposerDraft
} from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { useTranslate } from '@/i18n/use-translate'
import { workspaceRecipientDraft, workspaceRequestId } from './recipient-document'
import type { MentionHost } from './mention-host'

export function useWorkspaceMailReceipt(
  scope: string,
  host: MentionHost | null,
  currentHost: RefObject<MentionHost | null>,
  sending: RefObject<boolean>,
  editor: RefObject<NativeChatComposerInput | null>,
  display: ReturnType<typeof workspaceRecipientDraft>,
  setNotice: (value: string | null) => void
) {
  const t = useTranslate()
  // Pin a restored legacy draft to the id the previous version would have submitted.
  useLayoutEffect(() => {
    if (
      display &&
      !display.unsupported &&
      display.body &&
      display.recipient.nonce &&
      !display.recipient.deliveryNonce &&
      !display.recipient.requestId
    ) {
      editor.current?.updateMentionRequest?.(
        display.recipient.nonce,
        workspaceRequestId(display.recipient.nonce, display.body),
        true
      )
    }
  }, [display, editor])
  const editedNotice = t(
    'workspaceMentions.pendingEdit',
    'The previous text was delivered. Your edited draft is ready to send.'
  )
  const notice = useRef(setNotice)
  useLayoutEffect(() => {
    notice.current = setNotice
  }, [setNotice])
  return useCallback(
    (
      saved: ReturnType<typeof readNativeChatComposerDraft>,
      requestId: string,
      matches: boolean | undefined
    ) => {
      const current = readNativeChatComposerDraft(scope)
      const recipient = workspaceRecipientDraft(current.document)?.recipient
      if (!recipient || recipient.requestId !== requestId) {
        return
      }
      if (matches === undefined) {
        if (!sending.current && currentHost.current === host && current === saved) {
          notice.current(
            isNativeChatComposerDraftUnsaved(scope)
              ? t('workspaceMentions.draftFailed', 'Could not save the draft. Try sending again.')
              : t(
                  'workspaceMentions.unconfirmed',
                  'Delivery unconfirmed. Your draft is saved. Retry to check this message.'
                )
          )
        }
        return
      }
      if (current === saved && matches && recipient.submitted) {
        clearNativeChatComposerDraftIfUnchanged(scope, saved)
      } else if (
        currentHost.current === host &&
        (matches || current === saved) &&
        editor.current?.updateMentionRequest?.(recipient.nonce, null, false)
      ) {
        notice.current(editedNotice)
      }
    },
    [scope, host, currentHost, sending, editor, editedNotice, t]
  )
}
