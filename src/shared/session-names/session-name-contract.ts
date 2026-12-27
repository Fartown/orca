import type { AiVaultTitleAgent } from '../ai-vault/contracts/ai-vault-session-title'

export type ProviderNameEvidence =
  | { kind: 'named'; title: string; field: string }
  | { kind: 'absent' }
  | { kind: 'cleared' }
  | { kind: 'unavailable' }

export type SessionNameEvidence = {
  agent: AiVaultTitleAgent
  sessionId: string
  providerName: ProviderNameEvidence
  generatedTitle?: string | null
}

export type ProviderNameReader = (
  sessionId: string
) => Promise<string | null | ProviderNameEvidence>

export async function readProviderNameEvidence(
  read: ProviderNameReader | undefined,
  sessionId: string,
  field: string
): Promise<ProviderNameEvidence> {
  if (!read) {
    return { kind: 'unavailable' }
  }
  try {
    const value = await read(sessionId)
    if (typeof value === 'string') {
      return value.trim() ? { kind: 'named', title: value.trim(), field } : { kind: 'absent' }
    }
    return value ?? { kind: 'absent' }
  } catch {
    return { kind: 'unavailable' }
  }
}

/** Missing or unreadable evidence is not a provider rename or revocation. */
export function retainConfirmedProviderName(
  previous: ProviderNameEvidence | undefined,
  observation: ProviderNameEvidence
): ProviderNameEvidence {
  return (observation.kind === 'absent' || observation.kind === 'unavailable') &&
    previous?.kind === 'named'
    ? previous
    : observation
}
