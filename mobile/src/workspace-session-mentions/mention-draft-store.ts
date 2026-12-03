import { useSyncExternalStore } from 'react'
import { saveMobileNativeChatDraft } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-persistence'
import type { MobileMentionDraft } from './mention-draft'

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
    pendingRequestId(scope: string) {
      return drafts.get(scope)?.mention?.pending?.requestId
    },
    useDraft(scope: string | null) {
      const read = () => (scope ? drafts.get(scope)?.mention : undefined)
      return useSyncExternalStore(subscribe, read, read)
    },
    set(scope: string, mention: MobileMentionDraft | undefined) {
      const current = drafts.get(scope) ?? { text: '', editGeneration: 0 }
      update(scope, { ...current, mention })
    },
    settle(scope: string, requestId: string, refused = false) {
      const current = drafts.get(scope)
      const pending = current?.mention?.pending
      if (!current?.mention || !pending || pending.requestId !== requestId) {
        return
      }
      update(
        scope,
        !refused && current.text === pending.text
          ? { text: '', editGeneration: current.editGeneration + 1 }
          : { ...current, mention: { ...current.mention, pending: undefined } }
      )
    }
  }
}
