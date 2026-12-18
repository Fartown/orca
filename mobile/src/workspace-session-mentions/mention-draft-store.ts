import { useSyncExternalStore } from 'react'
import { saveMobileNativeChatDraft } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-persistence'
import {
  restoredMentionFields,
  samePendingMention,
  type MobileMentionDraft,
  type PendingMention
} from './mention-draft'

export { savedMentionFields } from './mention-draft'

export type MentionDraftField = { mention?: MobileMentionDraft }

type Draft = { text: string; editGeneration: number } & MentionDraftField

/** The draft a saved one restores to: its own text and skill origin, its mention aged to this edit. */
export function restoredDraft(
  saved: {
    text: string
    skillOrigin?: string
    mention?: MobileMentionDraft
    editGeneration?: number
  },
  currentGeneration: number | undefined
) {
  return {
    text: saved.text,
    ...restoredMentionFields(saved, currentGeneration),
    skillOrigin: saved.skillOrigin
  }
}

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
