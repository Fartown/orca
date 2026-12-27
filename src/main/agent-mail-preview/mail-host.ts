import type { RuntimeKey } from '../runtime/construction/runtime-key'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

export type TerminalMailHost = Pick<
  OrcaRuntimeService,
  | 'getExistingOrchestrationDb'
  | 'getOrchestrationDb'
  | 'orchestrationSenderNames'
  | 'getAgentRowsForProviderSession'
  | 'getTerminalHandleForPaneKey'
> &
  RuntimeKey

export type MailTranscript = { agent: string; sessionId: string; transcriptPath?: string }

export function matchesTerminal(
  host: TerminalMailHost,
  session: MailTranscript,
  terminal: string
): boolean {
  const keys = ['session_id', 'conversation_id'] as const
  const rows = keys.flatMap((key) =>
    host.getAgentRowsForProviderSession(session.agent, {
      key,
      id: session.sessionId,
      transcriptPath: session.transcriptPath
    })
  )
  const handles = new Set(
    rows.flatMap((row) => {
      if (row.agentType !== session.agent || row.providerSession?.id !== session.sessionId) {
        return []
      }
      const handle = row.terminalHandle ?? host.getTerminalHandleForPaneKey(row.paneKey)
      return handle ? [handle] : []
    })
  )
  return !handles.size || (handles.size === 1 && handles.has(terminal))
}

let desktopHost: TerminalMailHost | undefined

export function registerTerminalMailHost(runtime: TerminalMailHost): void {
  desktopHost = runtime
}

export function desktopTerminalMailHost(): TerminalMailHost | undefined {
  return desktopHost
}
