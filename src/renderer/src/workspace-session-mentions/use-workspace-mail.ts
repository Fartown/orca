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
import type { MentionHost } from './mention-host'
import { onWorkspaceMentionChange, publishWorkspaceMentionChange } from './mention-events'
import {
  newWorkspaceRecipient,
  workspaceRecipientDraft,
  workspaceRequestId
} from './recipient-document'

const EMPTY: MentionMessage[] = []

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
  setNotice: (value: string | null) => void
) {
  const t = useTranslate()
  const [history, setHistory] = useState<{ host: MentionHost; messages: MentionMessage[] } | null>(
    null
  )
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
    () => (draft.text.includes('@') ? workspaceRecipientDraft(draft.document) : null),
    [draft]
  )
  useEffect(() => {
    if (host?.state !== 'ready') {
      return
    }
    const refresh = { live: true, revision: 0 }
    const read = async () => {
      refresh.revision += 1
      const version = refresh.revision
      try {
        const { messages } = mentionHistoryResultSchema.parse(
          await callRuntimeRpc(
            host.target,
            'workspaceMentions.history',
            { source: host.source },
            { background: true, wake: false, beforeSend: host.beforeSend }
          )
        )
        if (!refresh.live || version !== refresh.revision) {
          return
        }
        setHistory({ host, messages })
      } catch {
        // A failed refresh leaves the last confirmed history in place.
      }
    }
    const stop = onWorkspaceMentionChange(
      host.target.kind === 'local' ? null : host.target.environmentId,
      host.source.worktreeId,
      () => {
        void read()
      }
    )
    void read()
    return () => {
      refresh.live = false
      stop()
    }
  }, [host, scope])
  const messages = history?.host === host ? (history?.messages ?? EMPTY) : EMPTY

  useEffect(() => {
    if (
      !display ||
      display.unsupported ||
      draft.images.length > 0 ||
      display.text !== draft.text ||
      !messages.some((message) => message.body === display.body && message.requestId)
    ) {
      return
    }
    const requestId = workspaceRequestId(display.recipient.nonce, display.body)
    if (
      messages.some(
        (message) => message.direction === 'outgoing' && message.requestId === requestId
      )
    ) {
      clearLetter(scope, draft)
    }
  }, [messages, display, draft, scope])

  const submit = (disabled: boolean, mixed: boolean): boolean => {
    const saved = readNativeChatComposerDraft(scope)
    if (!saved.text.includes('@') && !editor.current?.value.includes('@')) {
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
      setNotice(t('workspaceMentions.cannotSend', 'Reconnect to the session host before sending.'))
      return true
    }
    if (mixed || saved.images.length || letter.unsupported || letter.body.startsWith('/')) {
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
  return { messages, submit, reply, sending, recipient: display?.recipient }
}
