import { useSyncExternalStore } from 'react'
import { saveMobileNativeChatDraft } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-persistence'
import { samePendingMention, type MobileMentionDraft, type PendingMention } from './mention-draft'

type Draft = { text: string; editGeneration: number; mention?: MobileMentionDraft }

export function bindMentionDrafts(
  drafts: Map<string, Draft>,
  subscribe: (listener: () => void) => () => void,
  notify: () => void
) {
  function update(scope: string, draft: Draft) {
    drafts.set(scope, draft)
    saveMobileNativeChatDraft(scope, 'immediate')
    notify()
  }
  return {
    pending(scope: string) {
      return drafts.get(scope)?.mention?.pending
    },
    useDraft(scope: string | null) {
      const read = () => (scope ? drafts.get(scope)?.mention : undefined)
      return useSyncExternalStore(subscribe, read, read)
    },
    set(scope: string, mention: MobileMentionDraft | undefined) {
      const current = drafts.get(scope) ?? { text: '', editGeneration: 0 }
      update(scope, { ...current, mention })
    },
    settle(
      scope: string,
      attempted: PendingMention,
      outcome: 'delivered' | 'different-body' | 'refused' = 'delivered',
      previous?: PendingMention
    ) {
      const current = drafts.get(scope)
      const pending = current?.mention?.pending
      if (!current?.mention || !samePendingMention(pending, attempted)) {
        return false
      }
      update(
        scope,
        outcome === 'delivered' &&
          current.text === attempted.text &&
          current.editGeneration === attempted.generation
          ? { text: '', editGeneration: current.editGeneration + 1 }
          : {
              ...current,
              mention: {
                ...current.mention,
                pending: previous,
                ...(outcome !== 'refused' && { previousDelivered: true as const })
              }
            }
      )
      return true
    }
  }
}
