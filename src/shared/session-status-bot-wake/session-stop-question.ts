import { parseAskFromStatus } from '../native-chat/input/native-chat-ask'

/** What a waiting session asks, as its status carries it: an ask's questions, else the tool awaiting
 *  approval with its input. Empty when the status names neither. */
export function sessionStopQuestion(status: {
  interactivePrompt?: string | null
  toolName?: string | null
  toolInput?: string | null
}): string {
  const asked =
    parseAskFromStatus(status.interactivePrompt, status.toolName ?? undefined)
      ?.questions.map((question) => question.question.trim())
      .filter(Boolean) ?? []
  if (asked.length > 0) {
    return asked.join(' / ')
  }
  const tool = status.toolName?.trim()
  const input = status.toolInput?.trim()
  // A bare tool name (an ask whose questions only the host saw) says nothing the read command doesn't.
  return tool && input ? `${tool}：${input}` : ''
}
