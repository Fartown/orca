import type { AiVaultSessionTitle } from '../../../../../../shared/ai-vault/contracts/ai-vault-session-title'
import { isKnownHarnessInjectedUserTurnText } from '../../../../../../shared/agent-session/journal/harness-injected-user-turns'

export function isClaudeHarnessTitle(title: Pick<AiVaultSessionTitle, 'agent' | 'title'>): boolean {
  return title.agent === 'claude' && isKnownHarnessInjectedUserTurnText(title.title)
}
