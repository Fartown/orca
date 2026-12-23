// Kept apart from the runtime so plugin startup can fill the slot without loading automations.
import { markLocalEventSourcePlugins } from './local-event-sources-here'
import {
  pluginLocalEventSourceProviders,
  type LocalEventSourcePluginHost,
  type LocalEventSourceProvider
} from './local-event-source-provider'

let pluginHost: LocalEventSourcePluginHost | null = null
let providersOf: (() => Promise<LocalEventSourceProvider[]>) | null = null

/** The plugins that may provide local event sources; null where plugins do not run. */
export function setLocalEventSourcePluginHost(host: LocalEventSourcePluginHost | null): void {
  pluginHost = host
  markLocalEventSourcePlugins(host !== null)
  providersOf = host ? pluginLocalEventSourceProviders(host) : null
}

export const localEventSourceProviders = async (): Promise<LocalEventSourceProvider[]> =>
  providersOf && pluginHost ? providersOf() : []
