// Local sources' side of the conversation seam: their own deliveries and events. No Orca account
// signs them in, so an account reset must not clear what their running turns were told.
import { chatTurnFacts, watchChatNews } from '../external-conversations/external-conversation-chat'
import { ChatDeliveries } from '../external-conversations/external-conversation-chat-delivery'
import { chatPromptFacts } from '../external-conversations/external-conversation-chat-prompts'
import {
  ConversationEvents,
  type ConversationWatchListener
} from '../external-conversations/external-conversation-events'
import {
  HOST_CLOCK,
  type ExternalConversationHost,
  type ExternalConversationSeamDeps
} from '../external-conversations/external-conversation-host'
import { chatPromptReads } from '../external-conversations/external-conversation-prompt-standing'
import { conversationWorkerActivities } from '../external-conversations/external-conversation-workers'
import { isLocalConversation } from '../../shared/local-event-sources/local-conversation'

// Its own id: a held turn end one subscriber heard is not heard again, per subscriber id.
const LOCAL_CHAT_NEWS_SUBSCRIBER = 'external-conversations-local'

type Deps = Pick<
  ExternalConversationSeamDeps,
  'store' | 'readHookRow' | 'onAgentPaneChange' | 'watchedLocal'
>

export class LocalConversationChannel {
  readonly deliveries: ChatDeliveries
  events: ConversationEvents | null = null

  readonly covers = isLocalConversation
  private readonly signal: AbortSignal

  // Built in the seam's field initializers, before its deps are set: deps are read when first needed.
  constructor(
    private readonly deps: () => Deps,
    seam: { signal: AbortSignal; linkChat: ConstructorParameters<typeof ChatDeliveries>[0] }
  ) {
    this.signal = seam.signal
    this.deliveries = new ChatDeliveries((...link) => seam.linkChat(...link))
    // The seam's period ended: nothing is told from here on.
    this.signal.addEventListener(
      'abort',
      () => {
        this.events?.reset()
        this.deliveries.clear()
      },
      { once: true }
    )
  }

  or(key: { source: string }, cloud: ChatDeliveries): ChatDeliveries {
    return isLocalConversation(key) ? this.deliveries : cloud
  }

  eventsOr(key: { source: string }, cloud: ConversationEvents | null): ConversationEvents | null {
    return isLocalConversation(key) ? this.events : cloud
  }

  /** Whether a chat awaits a delivery's turn. A chat is named by its session alone, so both
   *  sources' deliveries are asked unless only the cloud's are wanted. */
  pending(cloud: ChatDeliveries, cloudOnly: boolean): (sessionId: string) => boolean {
    return (id) => cloud.pending(id) || (!cloudOnly && this.deliveries.pending(id))
  }

  /**
   * Its events are built once per seam and follow the chat host across reinstalls, so neither an
   * account reset nor a new host forgets a running turn. It takes no held turn end from the
   * cloud's watch: it subscribes under its own id.
   */
  watch(host: ExternalConversationHost, listener: ConversationWatchListener): () => void {
    if (this.signal.aborted) {
      throw new Error('connectors_disabled')
    }
    const { deliveries } = this
    const deps = this.deps()
    const facts = chatTurnFacts(host.chat, deps.store, (id) => deliveries.pending(id))
    this.events ??= new ConversationEvents({
      store: deps.store,
      readHookRow: deps.readHookRow,
      onAgentPaneChange: deps.onAgentPaneChange,
      ...chatPromptReads(host.chat),
      onChatNews: (heard) =>
        host.chat
          ? watchChatNews(host.chat, heard, undefined, true, LOCAL_CHAT_NEWS_SUBSCRIBER)
          : () => {},
      chatTurnOrigin: (sessionId, turnAt) => deliveries.origin(sessionId, turnAt),
      chatTurnDelivered: facts.delivered,
      runningTurnReported: facts.reported,
      chatTurnDelivery: (sessionId, turnAt) => deliveries.started(sessionId, turnAt),
      chatTurnWaiting: (sessionId) => deliveries.waiting(sessionId),
      workLinks: async (link) => (await host.bots?.workLinks(link)) ?? [],
      workerActivities: (links, options) => conversationWorkerActivities(host, links, options),
      promptsAudience: () => false,
      ...chatPromptFacts(host.chat),
      ...HOST_CLOCK,
      covers: isLocalConversation
    })
    const release = this.events.watch(listener)
    deps.watchedLocal?.()
    return release
  }
}
