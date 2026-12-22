// A local event source's provider: whatever on this machine reads the service and posts to it.
// Today that is a plugin worker answering the `eventSource.*` commands.
import {
  LOCAL_EVENT_SOURCE_COMMANDS,
  LocalEventSourceDescription,
  LocalEventSourcePollOutput,
  LocalEventSourcePostOutput,
  type LocalEventSourcePollInput,
  type LocalSourcePost
} from '../../shared/local-event-sources/local-event-source-contract'

export type LocalEventSourceProvider = {
  description: LocalEventSourceDescription
  poll(input: LocalEventSourcePollInput): Promise<LocalEventSourcePollOutput>
  post(post: LocalSourcePost): Promise<LocalEventSourcePostOutput>
}

/** The plugins that may be providers, and a way to run one's command. */
export type LocalEventSourcePluginHost = {
  /** Approved, enabled plugins with the commands each declares. */
  plugins(): readonly { pluginKey: string; commandIds: readonly string[] }[]
  invoke(pluginKey: string, commandId: string, args: unknown): Promise<unknown>
}

const { describe, poll, post } = LOCAL_EVENT_SOURCE_COMMANDS

/**
 * The providers among the host's plugins: each one that declares all three commands and describes
 * itself. A description is asked once per plugin until the plugin set changes; a plugin whose
 * description is unreadable, or whose id another already took, is no provider.
 */
export function pluginLocalEventSourceProviders(host: LocalEventSourcePluginHost) {
  const described = new Map<string, Promise<LocalEventSourceDescription | null>>()
  const describeOnce = (pluginKey: string): Promise<LocalEventSourceDescription | null> => {
    const known = described.get(pluginKey)
    if (known) {
      return known
    }
    const asked = host.invoke(pluginKey, describe, {}).then(
      (answer) => {
        const parsed = LocalEventSourceDescription.safeParse(answer)
        return parsed.success ? parsed.data : null
      },
      () => {
        // Asked again next time: the plugin may not have started yet.
        described.delete(pluginKey)
        return null
      }
    )
    described.set(pluginKey, asked)
    return asked
  }
  return async (): Promise<LocalEventSourceProvider[]> => {
    const candidates = host
      .plugins()
      .filter(({ commandIds }) => [describe, poll, post].every((id) => commandIds.includes(id)))
    for (const pluginKey of described.keys()) {
      if (!candidates.some((candidate) => candidate.pluginKey === pluginKey)) {
        described.delete(pluginKey)
      }
    }
    const providers: LocalEventSourceProvider[] = []
    for (const { pluginKey } of candidates) {
      const description = await describeOnce(pluginKey)
      if (!description || providers.some((taken) => taken.description.id === description.id)) {
        continue
      }
      providers.push({
        description,
        poll: async (input) =>
          LocalEventSourcePollOutput.parse(await host.invoke(pluginKey, poll, input)),
        post: async (body) =>
          LocalEventSourcePostOutput.parse(await host.invoke(pluginKey, post, body))
      })
    }
    return providers
  }
}
