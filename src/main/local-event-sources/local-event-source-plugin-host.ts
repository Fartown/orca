// The plugin service, as local event sources reach it: which approved plugins declare which
// commands, and a way to run one.
import { isInvalidDiscoveredPlugin } from '../plugins/discovery/plugin-discovery'
import type { PluginService } from '../plugins/plugin-service'
import type { LocalEventSourcePluginHost } from './local-event-source-provider'

// A provider reads a remote service: longer than a palette command, shorter than a tick.
const COMMAND_TIMEOUT_MS = 45_000

export function localEventSourcePluginHost(
  service: () => PluginService | null
): LocalEventSourcePluginHost {
  return {
    plugins: () => {
      const plugins = service()
      if (!plugins) {
        return []
      }
      return plugins.getDiscovered().flatMap((plugin) =>
        !isInvalidDiscoveredPlugin(plugin) && plugins.isApprovedPlugin(plugin)
          ? [
              {
                pluginKey: plugin.pluginKey,
                commandIds: plugin.manifest.contributes.commands.map((command) => command.id)
              }
            ]
          : []
      )
    },
    invoke: (pluginKey, commandId, args) => {
      const plugins = service()
      if (!plugins) {
        return Promise.reject(new Error('plugins are not running'))
      }
      return plugins.invokeCommand(pluginKey, commandId, args, Date.now() + COMMAND_TIMEOUT_MS)
    }
  }
}
