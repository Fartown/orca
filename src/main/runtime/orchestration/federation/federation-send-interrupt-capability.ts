import type {
  RuntimeOrchestrationEnvelope,
  RuntimeRpcResponse
} from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import {
  ORCHESTRATION_BEST_EFFORT_SEND_INTERRUPT_RUNTIME_CAPABILITY,
  ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY
} from '../../../../shared/orchestration/orchestration-runtime-capabilities'
import { orchestrationMigrationData } from '../../../../shared/orchestration/orchestration-rpc-contract'
import { INTERRUPT_UNAVAILABLE } from '../../../../shared/rpc-contract/orchestration/orchestration-params'
import { OrchestrationError } from '../orchestration-error'
import {
  orchestrationReadyTransportUnavailable,
  type OrchestrationEnvironmentCallOptions,
  type OrchestrationEnvironmentTransport
} from './environment-transport'
import { UnsentRequestError } from './unsent-request-error'

function isInterruptSend(method: string, params: unknown): params is { interrupt: true } {
  return (
    method === 'orchestration.send' &&
    typeof params === 'object' &&
    params !== null &&
    'interrupt' in params &&
    params.interrupt === true
  )
}

async function sendWithInterruptSupport(
  method: string,
  params: unknown,
  supportsInterrupt: boolean,
  send: (params: unknown) => Promise<RuntimeRpcResponse<unknown>>
): Promise<RuntimeRpcResponse<unknown>> {
  if (!isInterruptSend(method, params) || supportsInterrupt) {
    return send(params)
  }
  const { interrupt: _interrupt, ...plainSend } = params
  const response = await send(plainSend)
  if (response.ok && typeof response.result === 'object' && response.result !== null) {
    return { ...response, result: { ...response.result, interrupt: INTERRUPT_UNAVAILABLE } }
  }
  return response
}

export function readFederationRuntimeContract(response: RuntimeRpcResponse<unknown>): {
  runtimeId: string
  supportsSendInterrupt: boolean
} {
  if (!response.ok) {
    throw new UnsentRequestError(response.error.code, response.error.message, response.error.data)
  }
  const { result } = response
  const capabilities =
    result &&
    typeof result === 'object' &&
    'capabilities' in result &&
    Array.isArray(result.capabilities)
      ? result.capabilities
      : []
  if (!capabilities.includes(ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY)) {
    throw new OrchestrationError(
      'orchestration_migration_required',
      'The connected worker server does not support the current orchestration contract. No effects were applied.',
      orchestrationMigrationData('runtime_capability_missing')
    )
  }
  return {
    runtimeId: response._meta.runtimeId,
    supportsSendInterrupt: capabilities.includes(
      ORCHESTRATION_BEST_EFFORT_SEND_INTERRUPT_RUNTIME_CAPABILITY
    )
  }
}

export async function sendOnReadyFederationRuntime(args: {
  transport: OrchestrationEnvironmentTransport
  selector: string
  method: string
  params: unknown
  timeoutMs?: number
  envelope?: RuntimeOrchestrationEnvelope
  mutation: boolean
  options: OrchestrationEnvironmentCallOptions
}): Promise<RuntimeRpcResponse<unknown>> {
  const { transport, selector, method, params, timeoutMs, envelope, mutation, options } = args
  const ready =
    (await transport.acquireReady?.(selector, options.expectedEnvironmentPairingRevision)) ??
    orchestrationReadyTransportUnavailable(method)
  if (!('call' in ready)) {
    throw new UnsentRequestError(ready.error.code, ready.error.message, ready.error.data)
  }
  if (!mutation) {
    return ready.call(method, params, timeoutMs, envelope, options)
  }
  const verified = readFederationRuntimeContract(
    await ready.call('status.get', undefined, timeoutMs, undefined, { signal: options.signal })
  )
  return sendWithInterruptSupport(
    method,
    params,
    verified.supportsSendInterrupt,
    (selectedParams) =>
      ready.call(method, selectedParams, timeoutMs, envelope, {
        ...options,
        expectedRuntimeId: verified.runtimeId
      })
  )
}

/** Pins a mutation to the incarnation that proved the contract, re-verifying on restart or downgrade.
 *  Never caches a missing `--interrupt` capability across a paired-server upgrade. */
export async function sendOnVerifiedFederationRuntime(args: {
  selector: string
  method: string
  params: unknown
  verifiedRuntimeIds: Map<string, string>
  verifiedInterruptSupport: Map<string, boolean>
  send: (expectedRuntimeId: string, params: unknown) => Promise<RuntimeRpcResponse<unknown>>
  verify: () => Promise<{ runtimeId: string; supportsSendInterrupt: boolean }>
}): Promise<RuntimeRpcResponse<unknown>> {
  const { selector, method, params, verifiedRuntimeIds, verifiedInterruptSupport, send, verify } =
    args
  const verifiedRuntimeId = verifiedRuntimeIds.get(selector)
  const needsInterrupt = isInterruptSend(method, params)
  const sendVerified = (runtimeId: string, supportsInterrupt: boolean) =>
    sendWithInterruptSupport(method, params, supportsInterrupt, (selectedParams) =>
      send(runtimeId, selectedParams)
    )
  const cachedSupportsInterrupt = verifiedInterruptSupport.get(selector) === true

  if (verifiedRuntimeId && (!needsInterrupt || cachedSupportsInterrupt)) {
    const response = await send(verifiedRuntimeId, params)
    if (response.ok || response.error.code !== 'runtime_environment_changed') {
      return response
    }
    verifiedRuntimeIds.delete(selector)
    verifiedInterruptSupport.delete(selector)
  }

  const verified = await verify()
  const response = await sendVerified(verified.runtimeId, verified.supportsSendInterrupt)
  if (!response.ok && response.error.code === 'runtime_environment_changed') {
    verifiedRuntimeIds.delete(selector)
    verifiedInterruptSupport.delete(selector)
    const rechecked = await verify()
    return sendVerified(rechecked.runtimeId, rechecked.supportsSendInterrupt)
  }
  return response
}

export function sendResult(response: RuntimeRpcResponse<unknown>): unknown {
  if (response.ok === false) {
    throw new OrchestrationError(response.error.code, response.error.message, response.error.data)
  }
  return response.result
}
