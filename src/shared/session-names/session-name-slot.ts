import type { AiVaultSessionTitle } from '../ai-vault/contracts/ai-vault-session-title'
import { mintAgentSessionFallbackTitle } from '../agent-session-fallback-title'
import {
  resolveSessionDisplayTitle,
  type SessionDisplayTitleCandidates
} from '../session-display-title'
import {
  providerNameEvidenceEqual,
  retainConfirmedProviderName,
  type ProviderNameEvidence,
  type SessionNameEvidence
} from './session-name-contract'

function slotProviderName(
  slot: AiVaultSessionTitle | null | undefined
): ProviderNameEvidence | undefined {
  if (!slot || slot.providerName || slot.source || slot.kind !== 'named') {
    return slot?.providerName
  }
  const title = slot.title.trim()
  return title && title !== mintAgentSessionFallbackTitle(slot.agent, slot.sessionId)
    ? { kind: 'named', title, field: 'aiVaultSessionTitle.kind' }
    : undefined
}

/** An old peer's mixed-source title is a fallback, never proof of a native name. */
export function sessionNameSlotCandidates(
  slot: AiVaultSessionTitle | null | undefined
): SessionDisplayTitleCandidates {
  const legacyTitle =
    slot?.title === (slot ? mintAgentSessionFallbackTitle(slot.agent, slot.sessionId) : '')
      ? null
      : slot?.title
  const providerName = slotProviderName(slot)
  return {
    providerTitle: providerName?.kind === 'named' ? providerName.title : null,
    userTitle: slot?.manualTitle ?? (slot?.source === 'conversation-override' ? slot.title : null),
    generatedTitle:
      slot?.generatedTitle ??
      (slot && !providerName && slot.source !== 'conversation-override' ? legacyTitle : null)
  }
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

export function projectSessionNameSlot(args: {
  agent: AiVaultSessionTitle['agent']
  sessionId: string
  previous?: AiVaultSessionTitle | null
  title?: AiVaultSessionTitle
  evidence?: SessionNameEvidence
  manualTitle: string | null
}): AiVaultSessionTitle | null {
  const previous =
    args.previous?.agent === args.agent && args.previous.sessionId === args.sessionId
      ? args.previous
      : null
  const title =
    args.title?.agent === args.agent && args.title.sessionId === args.sessionId
      ? args.title
      : undefined
  if (args.agent === 'antigravity') {
    return title ?? previous
  }
  const evidence =
    args.evidence?.agent === args.agent && args.evidence.sessionId === args.sessionId
      ? args.evidence
      : undefined
  const incoming = slotProviderName(title)
  const saved = slotProviderName(previous)
  const latest = incoming ? retainConfirmedProviderName(saved, incoming) : saved
  const providerName = evidence
    ? retainConfirmedProviderName(latest, evidence.providerName)
    : latest
  const legacyTitle =
    title?.title ?? (previous?.source !== 'conversation-override' ? previous?.title : null)
  const generatedTitle =
    evidence?.generatedTitle ??
    title?.generatedTitle ??
    previous?.generatedTitle ??
    (!providerName ? legacyTitle : undefined)
  const slot: AiVaultSessionTitle = {
    agent: args.agent,
    sessionId: args.sessionId,
    title: legacyTitle ?? '',
    ...(providerName ? { providerName } : {}),
    ...(generatedTitle !== undefined ? { generatedTitle } : {}),
    manualTitle: args.manualTitle
  }
  const resolved = resolveSessionDisplayTitle({
    ...sessionNameSlotCandidates(slot),
    identityFallbackTitle: mintAgentSessionFallbackTitle(args.agent, args.sessionId)
  })
  if (!resolved) {
    return null
  }
  // Upstream readers of `kind` rank a session's own name (manual or provider) above quick-command labels.
  const named =
    resolved.source === 'user' ||
    resolved.source === 'provider' ||
    resolved.source === 'provider-snapshot'
  return {
    ...slot,
    title: resolved.title,
    kind: named ? 'named' : 'fallback',
    source: resolved.source === 'user' ? 'conversation-override' : 'provider'
  }
}
