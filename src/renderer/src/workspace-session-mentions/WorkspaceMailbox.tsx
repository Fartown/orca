import { createContext, type ComponentProps } from 'react'
import { NativeChatComposerRoomProvider } from '@/components/native-chat/NativeChatComposerRoomProvider'
import type { useWorkspaceMail } from './use-workspace-mail'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { MentionMessage } from '../../../shared/workspace-session-mentions/contracts'

export const WorkspaceSendLabel = createContext<string | undefined>(undefined)

export function WorkspaceMailbox({
  messages,
  reply,
  nextBefore,
  loadEarlier,
  loadingEarlier,
  canReply
}: {
  nextBefore: ReturnType<typeof useWorkspaceMail>['nextBefore']
  loadEarlier: () => void
  loadingEarlier: boolean
  messages: MentionMessage[]
  reply: (message: MentionMessage) => void
  canReply: boolean
}) {
  const t = useTranslate()
  if (!messages.length) {
    return null
  }
  const replies = new Set(
    messages.filter((message) => message.direction === 'incoming').map((message) => message.replyTo)
  )
  return (
    <details
      open
      className="mx-2 mb-1 rounded-md border border-border bg-card text-card-foreground"
    >
      <summary className="cursor-pointer px-2 py-1 text-xs font-medium">
        {t('workspaceMentions.mail', 'Session messages')}
      </summary>
      <div
        className="scrollbar-sleek max-h-36 divide-y divide-border overflow-y-auto px-2"
        role="log"
      >
        {messages.toReversed().map((msg) => (
          <div key={msg.messageId} className="py-1">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {msg.direction === 'incoming'
                  ? t('workspaceMentions.from', 'From {{name}}', { name: msg.peerTitle })
                  : t('workspaceMentions.to', 'To {{name}}', { name: msg.peerTitle })}
              </span>
              {msg.direction === 'incoming' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6"
                  disabled={!canReply}
                  onClick={() => reply(msg)}
                >
                  {t('workspaceMentions.reply', 'Reply to {{name}}', { name: msg.peerTitle })}
                </Button>
              ) : (
                <span>
                  {replies.has(msg.messageId)
                    ? t('workspaceMentions.replied', 'Replied')
                    : t('workspaceMentions.stored', 'In recipient’s inbox')}
                </span>
              )}
            </div>
            <p className="whitespace-pre-wrap break-words text-sm">{msg.body}</p>
          </div>
        ))}
        {nextBefore && (
          <Button size="sm" variant="ghost" disabled={loadingEarlier} onClick={loadEarlier}>
            {t('components.native-chat.loadEarlier', 'Load earlier messages')}
          </Button>
        )}
      </div>
    </details>
  )
}

type RoomProps = ComponentProps<typeof NativeChatComposerRoomProvider>

export function WorkspaceMailRoom({
  disabled,
  ...room
}: Omit<RoomProps, 'mentions'> & {
  mentions: RoomProps['mentions'] & { mail: ReturnType<typeof useWorkspaceMail> }
  disabled: boolean
}) {
  const { mail } = room.mentions
  return (
    <WorkspaceSendLabel.Provider value={mail.recipient?.label}>
      <WorkspaceMailbox
        messages={mail.messages}
        nextBefore={mail.nextBefore}
        loadEarlier={mail.loadEarlier}
        loadingEarlier={mail.loadingEarlier}
        reply={mail.reply}
        canReply={!disabled && !mail.recipient}
      />
      <NativeChatComposerRoomProvider {...room} />
    </WorkspaceSendLabel.Provider>
  )
}
