import type {
  AiVaultSessionTitlesArgs,
  AiVaultSessionTitlesResult
} from '../../shared/ai-vault/contracts/ai-vault-session-title'

type ResolveBatch = (
  requests: AiVaultSessionTitlesArgs['requests']
) => Promise<AiVaultSessionTitlesResult>

/**
 * A paired runtime older than TRAE support rejects a whole request that names `trae`, so TRAE's
 * titles travel in their own batch and a refusal leaves Claude and Codex names readable.
 */
export async function resolveTitlesInAgentBatches(
  requests: AiVaultSessionTitlesArgs['requests'],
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
