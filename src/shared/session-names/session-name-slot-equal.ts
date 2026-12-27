import type { AiVaultSessionTitle } from '../ai-vault/contracts/ai-vault-session-title'
import type { ProviderNameEvidence } from './session-name-contract'

// Apart from the naming rules: startup and the session scanners load this through the title contract.
export function providerNameEvidenceEqual(
  left: ProviderNameEvidence | undefined,
  right: ProviderNameEvidence | undefined
): boolean {
  if (left?.kind !== right?.kind) {
    return false
  }
  return (
    left?.kind !== 'named' ||
    (right?.kind === 'named' && left.title === right.title && left.field === right.field)
  )
}

export function sessionNameSlotEqual(
  left: AiVaultSessionTitle | null | undefined,
  right: AiVaultSessionTitle | null | undefined
): boolean {
  return (
    left?.agent === right?.agent &&
    left?.sessionId === right?.sessionId &&
    left?.title === right?.title &&
    left?.kind === right?.kind &&
    left?.source === right?.source &&
    left?.manualTitle === right?.manualTitle &&
    left?.generatedTitle === right?.generatedTitle &&
    providerNameEvidenceEqual(left?.providerName, right?.providerName)
  )
}
