import type { ReactNode } from 'react'
import { NativeChatDockTranscript } from '@/components/native-chat/pane/dock/NativeChatDock'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import { LocalTaskSessionChip } from './LocalTaskSessionChip'

export function LocalTaskChatTranscript({
  sessionId,
  worktreeId,
  children
}: {
  sessionId: string
  worktreeId: string | null
  children: ReactNode
}): React.JSX.Element {
  return (
    <NativeChatDockTranscript>
      <LocalTaskSessionChip pane={{ worktreeId, paneKey: chatPaneKey(sessionId), sessionId }} />
      {children}
    </NativeChatDockTranscript>
  )
}
