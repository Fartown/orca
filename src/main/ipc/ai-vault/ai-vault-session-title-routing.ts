import type {
  AiVaultSessionTitlesArgs,
  AiVaultSessionTitlesResult
} from '../../../shared/ai-vault/contracts/ai-vault-session-title'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseRoutableExecutionHostId,
  requestedExecutionHostScope
} from '../../../shared/execution-host/execution-host'
import { resolveLocalAiVaultSessionTitles } from '../../ai-vault/session-titles/session-title-resolver'
import {
  resolveRuntimeTitlesInAgentBatches,
  unavailableSessionTitlesResult
} from '../../../shared/session-names/runtime-title-agent-batches'

export type RuntimeAiVaultSessionTitleResolver = (
  environmentId: string,
  args: AiVaultSessionTitlesArgs
) => Promise<AiVaultSessionTitlesResult>

export async function resolveAiVaultSessionTitlesByHost(
  args: AiVaultSessionTitlesArgs,
  resolveRuntime?: RuntimeAiVaultSessionTitleResolver
): Promise<AiVaultSessionTitlesResult> {
  const executionHostScope = requestedExecutionHostScope(args.executionHostScope)
  if (executionHostScope === LOCAL_EXECUTION_HOST_ID) {
    return resolveLocalAiVaultSessionTitles(args.requests)
  }
  const parsed = parseRoutableExecutionHostId(executionHostScope)
  if (parsed?.kind === 'runtime' && resolveRuntime) {
    return resolveRuntimeTitlesInAgentBatches(args.requests, (requests) =>
      resolveRuntime(parsed.environmentId, { ...args, requests })
    )
  }
  return unavailableSessionTitlesResult(args.requests)
}
