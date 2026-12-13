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
import { resolveTitlesInAgentBatches } from '../../../shared/session-names/runtime-title-agent-batches'

export type RuntimeAiVaultSessionTitleResolver = (
  environmentId: string,
  args: AiVaultSessionTitlesArgs
) => Promise<AiVaultSessionTitlesResult>

function unavailableSessionTitlesResult(
  requests: AiVaultSessionTitlesArgs['requests']
): AiVaultSessionTitlesResult {
  if (requests.length === 0) {
    return { titles: [] }
  }
  return {
    titles: [],
    nameEvidence: requests.map(({ agent, sessionId }) => ({
      agent,
      sessionId,
      providerName: { kind: 'unavailable' as const }
    }))
  }
}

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
    return resolveTitlesInAgentBatches(args.requests, (requests) =>
      resolveRuntime(parsed.environmentId, { ...args, requests })
        .then((result) =>
          result.titles.length === 0 && !result.nameEvidence?.length && requests.length > 0
            ? unavailableSessionTitlesResult(requests)
            : result
        )
        .catch(() => unavailableSessionTitlesResult(requests))
    )
  }
  return unavailableSessionTitlesResult(args.requests)
}
