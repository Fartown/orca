import { isCodexFamilyAgent } from '../../trae-agent/codex-family'

// Only Claude (lane capture) and Codex (source) verify stop_hook_active re-entry; other agents' repeated Stops remain ambiguous ends.
export function agentReportsStopHookContinuation(agent: string | null | undefined): boolean {
  return agent === 'claude' || isCodexFamilyAgent(agent)
}
