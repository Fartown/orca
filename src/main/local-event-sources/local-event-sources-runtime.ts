// Local event sources on the runtime: their rules ride the automation tick, their conversations'
// turn ends are heard through the seam's local watch, and a plugin host supplies the providers.
import type { AutomationService } from '../automations/automation-service'
import { runtimeConversationHost } from '../external-conversations/external-conversation-runtime-host'
import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { isLocalTrigger } from '../../shared/local-event-sources/automation-local-triggers'
import { parseLocalConversationId } from '../../shared/local-event-sources/local-conversation'
import { LocalEventChecker } from './local-event-checker'
import { markLocalEventSourcePlugins } from './local-event-sources-here'
import {
  pluginLocalEventSourceProviders,
  type LocalEventSourcePluginHost,
  type LocalEventSourceProvider
} from './local-event-source-provider'
import { LocalSourceStateFile } from './local-source-state'
import { LocalTurnPosts } from './local-turn-posts'

let pluginHost: LocalEventSourcePluginHost | null = null
let providersOf: (() => Promise<LocalEventSourceProvider[]>) | null = null
let current: { checker: LocalEventChecker; posts: LocalTurnPosts } | null = null

/** The plugins that may provide local event sources; null where plugins do not run. */
export function setLocalEventSourcePluginHost(host: LocalEventSourcePluginHost | null): void {
  pluginHost = host
  markLocalEventSourcePlugins(host !== null)
  providersOf = host ? pluginLocalEventSourceProviders(host) : null
}

const providers = async (): Promise<LocalEventSourceProvider[]> =>
  providersOf && pluginHost ? providersOf() : []

/** What posts to local sources' threads on this runtime; null before automations are bound. */
export function localTurnPosts(): LocalTurnPosts | null {
  return current?.posts ?? null
}

export function localEventSourceStanding(provider: string) {
  return current?.checker.standing(provider) ?? null
}

export function bindLocalEventSourcesToAutomations(
  service: Pick<AutomationService, 'onTick' | 'stop'>,
  store: Pick<Store, 'listAutomations' | 'getBots'>,
  runtime: Pick<
    OrcaRuntimeService,
    'runAutomationForEvent' | 'getExternalConversationSeam' | 'requireStore'
  > &
    Parameters<typeof runtimeConversationHost>[0]
): void {
  const state = new LocalSourceStateFile()
  // Nothing is polled, heard or owed until the saved state is read: an owed post must not be
  // overwritten by a write made before it was known.
  let loaded = false
  const checker = new LocalEventChecker({
    providers,
    automations: () => store.listAutomations(),
    bots: () => store.getBots(),
    runForEvent: (automationId, event) => runtime.runAutomationForEvent(automationId, event),
    readCursor: (provider) => state.read().cursors[provider],
    writeCursor: (provider, cursor) => state.update((saved) => (saved.cursors[provider] = cursor)),
    now: () => Date.now()
  })
  const posts = new LocalTurnPosts({
    providers,
    readPending: () => state.read().posts,
    writePending: (pending) => state.update((saved) => (saved.posts = pending)),
    persisted: () => state.saved(),
    botNameOf: (conversation) => {
      const botId = parseLocalConversationId(conversation.externalId)?.botId
      return botId ? store.getBots().find((bot) => bot.id === botId)?.name : undefined
    },
    now: () => Date.now()
  })
  let release: (() => void) | null = null
  let stopped = false
  const hasLocalRule = (): boolean =>
    store
      .listAutomations()
      .some((automation) => automation.enabled && (automation.on ?? []).some(isLocalTrigger))
  // Watched from the first tick that finds a seam, for the seam's whole life: the local watch is
  // built once and follows the chat host itself, so a running turn is never forgotten.
  const watch = (): void => {
    const seam = runtime.getExternalConversationSeam()
    if (release || !seam || seam.signal.aborted) {
      return
    }
    release = seam.local.watch(runtimeConversationHost(runtime), posts.heard)
    seam.signal.addEventListener('abort', () => (release = null), { once: true })
  }
  const wanted = (): boolean => hasLocalRule() || state.read().posts.length > 0 || release !== null
  const before = service.onTick
  service.onTick = () => {
    before?.()
    if (stopped || !loaded) {
      return
    }
    // Without a rule or an owed post there is nothing to hear: no watch, no provider started.
    if (!wanted()) {
      return
    }
    watch()
    void checker.tick()
    void posts.flush()
  }
  // Heard as soon as the state is read, not at the first tick: a turn a restart continued may end
  // before then. A turn end told meanwhile stays held for this watch.
  void state.load().then(() => {
    if (stopped) {
      return
    }
    loaded = true
    current = { checker, posts }
    try {
      if (wanted()) {
        watch()
      }
    } catch (error) {
      console.warn('[local-sources] could not watch yet; the next tick tries again', error)
    }
  })
  const stop = service.stop.bind(service)
  service.stop = () => {
    stopped = true
    checker.stop()
    release?.()
    release = null
    current = null
    stop()
  }
}
