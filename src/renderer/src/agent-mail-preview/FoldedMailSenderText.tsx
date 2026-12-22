import { NativeChatAgentMessageSenderNames } from '@/components/native-chat/messages/agent-senders/NativeChatAgentMessageSenders'
import { useAgentMessageSenderName } from '@/components/native-chat/messages/agent-senders/native-chat-agent-message-sender-label'
import { foldedMailSenderLabel } from '../../../shared/agent-session/view/messages/folded-mail-card'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  AgentMessageSender,
  AgentMessageSource
} from '../../../shared/agent-session/journal/agent-session-message-source'

export function FoldedMailSenderText({
  from,
  spoken,
  sender,
  worktreeId,
  target,
  fallback
}: {
  from: AgentMessageSource
  spoken: boolean
  sender: AgentMessageSender
  worktreeId: string | null
  target?: RuntimeClientTarget
  fallback: string
}): React.JSX.Element {
  const resolved = useAgentMessageSenderName(sender, worktreeId, target)
  const label = foldedMailSenderLabel(sender, resolved, fallback)
  return (
    <span className="flex min-w-0 max-w-fit flex-1 basis-0 items-center gap-1 [&>button]:min-w-0 [&>span]:min-w-0 [&>[data-slot=badge]]:max-w-[min(7rem,50%)]">
      <NativeChatAgentMessageSenderNames
        from={from}
        shown={[sender]}
        more={0}
        chatWorktreeId={worktreeId}
        target={target}
        spoken={spoken}
        name={resolved}
        label={label}
        title={label}
      />
    </span>
  )
}
