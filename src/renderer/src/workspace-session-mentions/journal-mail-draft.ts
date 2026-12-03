import {
  hasLocalChange,
  records,
  refusedScopes,
  unconfirmed
} from '@/components/native-chat/drafts/native-chat-composer-draft-memory'
import { flushNativeChatComposerDrafts } from '@/components/native-chat/drafts/native-chat-composer-draft-persistence'
import { journalNativeChatComposerDraftChanges } from '@/components/native-chat/drafts/native-chat-composer-draft-journal'

/** The submitting tab may close as soon as its click handler returns. */
export function journalNativeChatComposerDraftForSend(scope: string): boolean {
  if (!hasLocalChange(scope)) {
    return records.has(scope) && !refusedScopes.has(scope)
  }
  flushNativeChatComposerDrafts()
  const change = unconfirmed.get(scope)
  return !!change?.draft && journalNativeChatComposerDraftChanges(new Map([[scope, change]]))
}
