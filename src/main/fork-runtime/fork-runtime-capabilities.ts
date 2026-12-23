import type { RuntimeCapability } from '../../shared/remote-runtime/protocol/protocol-version'
import { WORKSPACE_SESSION_MENTIONS_CAPABILITY } from '../../shared/workspace-session-mentions/contracts'
import {
  DURABLE_CHAT_COMPOSER_CAPABILITY,
  DURABLE_CHAT_TRAE_COMPOSER_CAPABILITY
} from '../../shared/native-chat-view-recovery/durable-chat-submit'

type ForkCapabilities = {
  durablePromptDelivery: boolean
  capabilities: RuntimeCapability[]
}

const forkCapabilitiesByBase = new WeakMap<RuntimeCapability[], ForkCapabilities>()

/** Returns the same frozen array while its inputs hold, as the upstream status cache does. */
export function withForkRuntimeCapabilities(
  base: RuntimeCapability[],
  durablePromptDelivery: boolean
): RuntimeCapability[] {
  const cached = forkCapabilitiesByBase.get(base)
  if (cached?.durablePromptDelivery === durablePromptDelivery) {
    return cached.capabilities
  }
  const capabilities = base.filter(
    (capability) =>
      (capability !== DURABLE_CHAT_COMPOSER_CAPABILITY &&
        capability !== DURABLE_CHAT_TRAE_COMPOSER_CAPABILITY) ||
      durablePromptDelivery
  )
  capabilities.push(WORKSPACE_SESSION_MENTIONS_CAPABILITY)
  Object.freeze(capabilities)
  forkCapabilitiesByBase.set(base, { durablePromptDelivery, capabilities })
  return capabilities
}
