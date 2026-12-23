import type { AiVaultSessionTitle } from '../../shared/ai-vault/contracts/ai-vault-session-title'
import type { AiVaultSession } from '../../shared/ai-vault/contracts/ai-vault-types'
import type { ProviderNameEvidence } from '../../shared/session-names/session-name-contract'

type ScannedSessionNameEvidence = {
  providerName?: ProviderNameEvidence
  generatedTitle?: string | null
}

/** The native name evidence a scan carries forward, omitting what the source never recorded. */
export function scannedSessionNameEvidence(
  source: ScannedSessionNameEvidence
): ScannedSessionNameEvidence {
  return {
    ...(source.providerName ? { providerName: source.providerName } : {}),
    ...(source.generatedTitle !== undefined ? { generatedTitle: source.generatedTitle } : {})
  }
}

/** A scanned session's title-cache entry: its kind, or its transcript while the kind is unknown, plus name evidence. */
export function scannedSessionNameEvidenceTitle(
  session: AiVaultSession,
  agent: AiVaultSessionTitle['agent']
): AiVaultSessionTitle & { transcriptPath?: string } {
  return {
    agent,
    sessionId: session.sessionId,
    title: session.title.trim(),
    ...(session.titleKind ? { kind: session.titleKind } : { transcriptPath: session.filePath }),
    ...scannedSessionNameEvidence(session)
  }
}
