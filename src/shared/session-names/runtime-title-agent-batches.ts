import type {
  AiVaultSessionTitlesArgs,
  AiVaultSessionTitlesResult
} from '../ai-vault/contracts/ai-vault-session-title'

type TitleRequests = AiVaultSessionTitlesArgs['requests']
type ResolveBatch = (requests: TitleRequests) => Promise<AiVaultSessionTitlesResult>

/** Every requested session's provider name reads as unavailable, so names already shown stay. */
export function unavailableSessionTitlesResult(
  requests: TitleRequests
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

/**
 * A paired runtime older than TRAE support rejects a whole request that names `trae`, so TRAE's
 * titles travel in their own batch and a refusal leaves Claude and Codex names readable.
 */
export async function resolveTitlesInAgentBatches(
  requests: TitleRequests,
  resolveBatch: ResolveBatch
): Promise<AiVaultSessionTitlesResult> {
  const trae = requests.filter((request) => request.agent === 'trae')
  if (trae.length === 0 || trae.length === requests.length) {
    return resolveBatch(requests)
  }
  const results = await Promise.all([
    resolveBatch(requests.filter((request) => request.agent !== 'trae')),
    resolveBatch(trae)
  ])
  const nameEvidence = results.flatMap((result) => result.nameEvidence ?? [])
  return {
    titles: results.flatMap((result) => result.titles),
    ...(results.some((result) => result.nameEvidence) ? { nameEvidence } : {})
  }
}

/**
 * The desktop and browser read of a paired runtime's names: a batch that fails, or answers nothing
 * for the sessions it was asked about, reports them unavailable instead of nameless.
 */
export function resolveRuntimeTitlesInAgentBatches(
  requests: TitleRequests,
  resolveBatch: ResolveBatch
): Promise<AiVaultSessionTitlesResult> {
  return resolveTitlesInAgentBatches(requests, (batch) =>
    Promise.resolve()
      .then(() => resolveBatch(batch))
      .then((result) =>
        result.titles.length === 0 && !result.nameEvidence?.length && batch.length > 0
          ? unavailableSessionTitlesResult(batch)
          : result
      )
      .catch(() => unavailableSessionTitlesResult(batch))
  )
}
