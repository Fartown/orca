import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import type { RefObject } from 'react'
import type { NativeChatComposerInput } from '@/components/native-chat/composer/editor/native-chat-composer-input'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft,
  clearNativeChatComposerDraftIfUnchanged
} from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { sameNativeChatComposerDraftDocument } from '@/components/native-chat/drafts/native-chat-composer-draft-comparison'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useTranslate } from '@/i18n/use-translate'
import {
  mentionHistoryResultSchema,
  mentionReceiptSchema,
  type MentionMessage
} from '../../../shared/workspace-session-mentions/contracts'
import type { NativeChatSendClassification } from '../../../shared/native-chat/input/commands/native-chat-slash-commands'
import type { MentionHost } from './mention-host'
import { onWorkspaceMentionChange, publishWorkspaceMentionChange } from './mention-events'
import {
  newWorkspaceRecipient,
  workspaceRecipientDraft,
  workspaceRequestId
} from './recipient-document'

import { createMentionHistoryPager } from '../../../shared/workspace-session-mentions/history-pages'

// Saved recipient nodes from before the # shortcut serialize with @.
const hasRecipientSigil = (text: string | undefined) => text?.includes('#') || text?.includes('@')

function clearLetter(scope: string, draft: ReturnType<typeof readNativeChatComposerDraft>) {
  if (
    sameNativeChatComposerDraftDocument(readNativeChatComposerDraft(scope).document, draft.document)
  ) {
    clearNativeChatComposerDraftIfUnchanged(scope, draft)
  }
}

export function useWorkspaceMail(
  host: MentionHost | null,
  scope: string,
  editor: RefObject<NativeChatComposerInput | null>,
  setNotice: (value: string | null) => void,
  classifySend: (body: string) => NativeChatSendClassification
) {
  const t = useTranslate()
  const [sending, setSending] = useState(false)
  const lock = useRef(false)
  const currentHost = useRef(host)
  useLayoutEffect(() => {
    currentHost.current = host
    return () => {
      currentHost.current = null
    }
  }, [host])
  const subscribeDraft = useCallback(
    (read: () => void) => subscribeToNativeChatComposerDraft(scope, read),
    [scope]
  )
  const draft = useSyncExternalStore(subscribeDraft, () => readNativeChatComposerDraft(scope))
  const display = useMemo(
    () => (hasRecipientSigil(draft.text) ? workspaceRecipientDraft(draft.document) : null),
    [draft]
  )
  const pager = useMemo(
    () =>
      createMentionHistoryPager(async (before) => {
        if (!host || host.state !== 'ready') {
          throw new Error('workspace_mention_source_changed')
        }
        const saved = readNativeChatComposerDraft(scope)
        const letter =
          before || saved.images.length || !hasRecipientSigil(saved.text)
            ? null
            : workspaceRecipientDraft(saved.document)
        const requestId =
          letter && !letter.unsupported && saved.text === letter.text
            ? workspaceRequestId(letter.recipient.nonce, letter.body)
            : undefined
        const page = mentionHistoryResultSchema.parse(
          await callRuntimeRpc(
            host.target,
            'workspaceMentions.history',
            { source: host.source, before, requestId },
            { background: true, wake: false, beforeSend: host.beforeSend }
          )
        )
        if (requestId && page.storedRequestId === requestId) {
          clearLetter(scope, saved)
        }
        return page
      }),
    [host, scope]
  )
  const history = useSyncExternalStore(pager.subscribe, pager.snapshot, pager.snapshot)
  useEffect(() => {
    if (host?.state !== 'ready') {
      return
    }
    const stop = onWorkspaceMentionChange(
      host.target.kind === 'local' ? null : host.target.environmentId,
      host.source.worktreeId,
      () => {
        void pager.refresh()
      }
    )
    void pager.refresh()
    return stop
  }, [host, pager])

  const submit = (disabled: boolean, mixed: boolean): boolean => {
    const saved = readNativeChatComposerDraft(scope)
    if (!hasRecipientSigil(saved.text) && !hasRecipientSigil(editor.current?.value)) {
      return false
    }
    const letter = workspaceRecipientDraft(saved.document)
    const liveLetter = workspaceRecipientDraft(editor.current?.readDocument?.())
    if (!letter && !liveLetter) {
      return false
    }
    if (lock.current || disabled) {
      return true
    }
    if (
      !letter ||
      !liveLetter ||
      liveLetter.recipient.nonce !== letter.recipient.nonce ||
      liveLetter.recipient.recipientRef !== letter.recipient.recipientRef ||
      liveLetter.recipient.replyTo !== letter.recipient.replyTo ||
      letter.text !== saved.text ||
      letter.text !== editor.current?.value ||
      !letter.recipient.nonce
    ) {
      setNotice(t('workspaceMentions.reselect', 'Choose the recipient again. Your draft is saved.'))
      return true
    }
    if (!host || host.state !== 'ready') {
      setNotice(
        host?.state === 'legacy'
          ? t(
              'workspaceMentions.legacy',
              'You can keep using the older SSH terminal. To mention a session with #, open a chat managed by the current runtime in this workspace.'
            )
          : t('workspaceMentions.cannotSend', 'Reconnect to the session host before sending.')
      )
      return true
    }
    if (
      mixed ||
      saved.images.length ||
      letter.unsupported ||
      classifySend(letter.body) === 'command'
    ) {
      setNotice(
        t(
          'workspaceMentions.plainText',
          'Send one recipient and plain text. Remove attachments, references, and commands.'
        )
      )
      return true
    }
    if (!letter.body) {
      setNotice(t('workspaceMentions.addBody', 'Write a message to send.'))
      return true
    }
    lock.current = true
    setSending(true)
    setNotice(null)
    const { recipient, body } = letter
    void (async () => {
      try {
        const requestId = workspaceRequestId(recipient.nonce, body)
        if (currentHost.current !== host) {
          return
        }
        const action = recipient.replyTo
          ? { kind: 'reply', messageId: recipient.replyTo, body }
          : { kind: 'send', recipientRef: recipient.recipientRef, body }
        mentionReceiptSchema.parse(
          await callRuntimeRpc(
            host.target,
            'workspaceMentions.submit',
            { source: host.source, requestId, action },
            {
              wake: false,
              beforeSend() {
                host.beforeSend()
                if (currentHost.current !== host) {
                  throw new Error('host_changed')
                }
              }
            }
          )
        )
        clearLetter(scope, saved)
        publishWorkspaceMentionChange(
          host.target.kind === 'environment' ? host.target.environmentId : null,
          host.source.worktreeId
        )
      } catch (error) {
        if (
          currentHost.current === host &&
          readNativeChatComposerDraft(scope).document === saved.document
        ) {
          setNotice(
            error instanceof Error &&
              /workspace_mention_(source|recipient|target|peer).*changed|workspace_mention_.*unavailable/.test(
                error.message
              )
              ? t('workspaceMentions.reselect', 'Choose the recipient again. Your draft is saved.')
              : t(
                  'workspaceMentions.unconfirmed',
                  'Delivery unconfirmed. Your draft is saved. Retry to check this message.'
                )
          )
        }
      }
    })().finally(() => {
      lock.current = false
      setSending(false)
    })
    return true
  }
  const reply = (message: MentionMessage) => {
    if (display || editor.current?.disabled || message.direction !== 'incoming') {
      return
    }
    const recipient = newWorkspaceRecipient(message.peerTitle, '', message.messageId)
    editor.current?.insertMention?.(0, 0, recipient.token, recipient)
    editor.current?.focus()
  }
  return {
    ...history,
    loadEarlier: pager.loadEarlier,
    submit,
    reply,
    sending,
    recipient: display?.recipient
  }
}
