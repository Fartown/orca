import { mobileTuiAgentLabel } from '../agents/mobile-tui-agents'
import type { MobileSessionContinuationAgent } from './continuation-agents'

/** Mobile has no i18n catalog yet, so these stay inline English. Each line mirrors a
 *  desktop `components.agentSessionContinuation.*` key so the two surfaces read alike. */
export const CONTINUATION_COPY = {
  menuLabel: 'Continue in New Session…',
  sheetTitleFallback: 'Current session',
  originalAgent: (agent: MobileSessionContinuationAgent): string =>
    `Original agent: ${mobileTuiAgentLabel(agent)}`,
  /** Named after the mode the row switches *to*; the hint describes the mode in effect now. */
  switchToFull: 'Switch to full session transcript',
  switchToFocused: 'Switch to focused handoff',
  modeFocusedHint:
    'Now: focused handoff — uses the latest status and current workspace, reading older transcript details only when needed.',
  modeFullHint:
    'Now: full session transcript — the new Agent reads the complete saved session first. This can take longer and use more of your plan.',
  continueWith: (agent: MobileSessionContinuationAgent): string =>
    `Continue with ${mobileTuiAgentLabel(agent)}`,
  continueWithHint: 'Starts a new session in this workspace',
  detecting: 'Detecting Agents…',
  noAgents: 'No Claude, Codex or Trae detected on this workspace host',
  detectFailed: 'Could not detect Agents on this workspace host',
  sent: (agent: MobileSessionContinuationAgent): string =>
    `Session context sent to ${mobileTuiAgentLabel(agent)} in a new session.`,
  launchFailed: (agent: MobileSessionContinuationAgent): string =>
    `Could not start a new ${mobileTuiAgentLabel(agent)} session.`,
  deliveryFailed: (agent: MobileSessionContinuationAgent): string =>
    `The new ${mobileTuiAgentLabel(agent)} session started, but its context could not be sent.`,
  noContext: 'No session context is available to continue in a new session.',
  deliveryUnknown: 'The context may have been sent. Check the new session.',
  busy: 'Another continuation is still starting.'
} as const
