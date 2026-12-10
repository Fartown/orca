// Which links one ConversationEvents instance tells of, when the seam runs one per kind of source.
import type { ExternalConversationLink } from '../../shared/connectors/external-conversation-link'
import type { ExternalConversationLinkStore } from '../external-conversations/external-conversation-link-index'
import {
  allLinks,
  findLinkForPane,
  type LinkedConversation
} from '../external-conversations/external-conversation-links'

type Covers = ((link: ExternalConversationLink) => boolean) | undefined

export function coveredLinks(
  store: ExternalConversationLinkStore,
  covers: Covers
): LinkedConversation[] {
  const links = [...allLinks(store)]
  return covers ? links.filter(({ link }) => covers(link)) : links
}

export function coveredLinkForPane(
  store: ExternalConversationLinkStore,
  paneKey: string,
  covers: Covers
): LinkedConversation | null {
  const first = findLinkForPane(store, paneKey)
  if (!covers || !first || covers(first.link)) {
    return first
  }
  // The pane's first link is another instance's; one of its other links may be this one's.
  return coveredLinks(store, covers).find(({ link }) => link.paneKey === paneKey) ?? null
}
