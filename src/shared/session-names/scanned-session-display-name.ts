import type { AiVaultSessionTitle } from '../ai-vault/contracts/ai-vault-session-title'
import type { AiVaultSession } from '../ai-vault/contracts/ai-vault-types'
import { mintAgentSessionFallbackTitle } from '../agent-session-fallback-title'
import { resolveSessionDisplayTitle } from '../session-display-title'

/** Claude child transcripts may carry their parent's resumable session ID. */
export function hasIndependentScannedSessionIdentity(
  session: Pick<AiVaultSession, 'sessionId'> & { subagent?: AiVaultSession['subagent'] }
): boolean {
  return !session.subagent || session.subagent.parentSessionId !== session.sessionId
}

/** Shared public display name for scanned History rows across desktop and mobile. */
export function resolveScannedSessionDisplayName(
  session: Pick<AiVaultSession, 'id' | 'agent' | 'title'> &
    Partial<
      Pick<
        AiVaultSession,
        'sessionId' | 'providerName' | 'generatedTitle' | 'subagent' | 'titleKind'
      >
    >,
  options: {
    cached?: Pick<AiVaultSessionTitle, 'providerName' | 'generatedTitle'>
    userTitle?: string | null
  } = {}
): string {
  const independentIdentity =
    !session.subagent ||
    !session.sessionId ||
    session.subagent.parentSessionId !== session.sessionId
  const providerName =
    (independentIdentity ? options.cached?.providerName : undefined) ?? session.providerName
  const cachedGenerated = independentIdentity ? options.cached?.generatedTitle : undefined
  const fallbackId = (independentIdentity ? session.sessionId : session.id) ?? session.id ?? ''
  // Antigravity names come from its own metadata file, never from mixed-provenance scans, so a named row is native even without evidence.
  const namedTitle =
    session.agent === 'antigravity' && session.titleKind === 'named' ? session.title : null
  return (
    resolveSessionDisplayTitle({
      providerTitle: providerName?.kind === 'named' ? providerName.title : namedTitle,
      userTitle: independentIdentity ? options.userTitle : null,
      generatedTitle:
        cachedGenerated ?? session.generatedTitle ?? (!providerName ? session.title : null),
      identityFallbackTitle: fallbackId
        ? mintAgentSessionFallbackTitle(session.agent, fallbackId)
        : null
    })?.title ?? session.title
  )
}
