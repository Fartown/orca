import type { RuntimeCapability } from '../../shared/remote-runtime/protocol/protocol-version'
import { WORKSPACE_SESSION_MENTIONS_CAPABILITY } from '../../shared/workspace-session-mentions/contracts'
import { DURABLE_CHAT_COMPOSER_CAPABILITY } from '../../shared/native-chat-view-recovery/durable-chat-submit'
import { localTasksReadiness } from '../local-tasks/local-tasks-readiness'
import { localTasksRuntimeCapabilities } from '../local-tasks/local-tasks-runtime-capability'

type ForkCapabilities = {
  servesLocalTasks: boolean
  durablePromptDelivery: boolean
  capabilities: RuntimeCapability[]
}

const forkCapabilitiesByBase = new WeakMap<RuntimeCapability[], ForkCapabilities>()

/** Returns the same frozen array while its inputs hold, as the upstream status cache does. */
export function withForkRuntimeCapabilities(
  base: RuntimeCapability[],
  durablePromptDelivery: boolean
): RuntimeCapability[] {
  const servesLocalTasks = localTasksReadiness.isTaskHost()
  const cached = forkCapabilitiesByBase.get(base)
  if (
    cached?.servesLocalTasks === servesLocalTasks &&
    cached.durablePromptDelivery === durablePromptDelivery
  ) {
    return cached.capabilities
  }
  const capabilities = base.filter(
    (capability) => capability !== DURABLE_CHAT_COMPOSER_CAPABILITY || durablePromptDelivery
  )
  capabilities.push(WORKSPACE_SESSION_MENTIONS_CAPABILITY)
  capabilities.push(...localTasksRuntimeCapabilities())
  Object.freeze(capabilities)
  forkCapabilitiesByBase.set(base, { servesLocalTasks, durablePromptDelivery, capabilities })
  return capabilities
}
