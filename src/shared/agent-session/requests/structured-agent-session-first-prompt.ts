import { mentionNamingText } from '../../workspace-session-mentions/mention-naming-text'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import { isRootAgentJournalItem } from '../journal/agent-session-journal-producer'
import { connectorMessageShownBlocks } from '../../connector-asker-prompt'
import { antigravityUserDisplayText } from '../view/messages/antigravity-orca-context-prefix'
import { claudeSavedPromptBlocks } from '../view/messages/claude-saved-prompt'
import { isStructuredAgentSessionCommandEntry } from './structured-agent-session-command-entry'
import { orcaDispatchTaskBodyOffset } from '../../orchestration/workers/orca-dispatch-status-prompt'
import { sliceAtCodeUnitLimit } from '../../text/surrogate-safe-text-slice'
import { splitBotMentions } from '../../bots/turns/bot-mention-context'
import { stripSentImagePromptMarkers } from '../../native-chat/transcript/images/native-chat-sent-image-prompt-markers'

export const STRUCTURED_CHAT_NAME_PROMPT_LIMIT = 4000

export function hasStructuredChatPromptText(prompt: string): boolean {
  return /[\p{L}\p{N}]/u.test(prompt)
}

export function firstStructuredAgentSessionPrompt(
  items: readonly AgentJournalRenderItem[]
): string {
  for (const item of items) {
    const body = item.body
    if (
      body.kind !== 'message' ||
      body.role !== 'user' ||
      !isRootAgentJournalItem(item) ||
      isStructuredAgentSessionCommandEntry(body) ||
      // Orca's own turns (a bot's kickoff, a card click, a takeover) are not what was asked.
      (body.origin !== undefined && body.origin !== 'connector')
    ) {
      continue
    }
    let prompt = ''
    const mention = mentionNamingText(body)
    const agyUser = mention === undefined ? antigravityUserDisplayText(item) : undefined
    if (agyUser === null) {
      continue
    }
    const shownText = mention ?? agyUser
    const blocks =
      shownText !== undefined
        ? [{ type: 'text' as const, text: shownText }]
        : (claudeSavedPromptBlocks(item) ?? connectorMessageShownBlocks(body))
    const isWorkerTask = body.from?.orchestration?.message === 'task'
    const imageCount = blocks.filter((block) => block.type === 'image-ref').length
    for (const block of blocks) {
      if (block.type === 'text') {
        if (prompt) {
          prompt += '\n'
        }
        const text = isWorkerTask
          ? block.text.slice(orcaDispatchTaskBodyOffset(block.text) ?? 0)
          : block.text
        // A title names what was asked; `[Image #N]` only says where an image sat.
        prompt += sliceAtCodeUnitLimit(
          splitBotMentions(stripSentImagePromptMarkers(text, imageCount))
            .map((part) => (typeof part === 'string' ? part : `@${part.name}`))
            .join(''),
          STRUCTURED_CHAT_NAME_PROMPT_LIMIT - prompt.length
        )
        if (prompt.length >= STRUCTURED_CHAT_NAME_PROMPT_LIMIT) {
          break
        }
      }
    }
    if (hasStructuredChatPromptText(prompt)) {
      return prompt.trim()
    }
  }
  return ''
}
