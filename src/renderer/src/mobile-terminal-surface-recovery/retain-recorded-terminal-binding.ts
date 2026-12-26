import type { ConnectPanePtySession } from '@/components/terminal-pane/pty-connection/connect-pane-pty-session'
import { armPaneOwnerRetry } from '@/components/terminal-pane/pty-connection/host-ownership/pane-owner-recovery'
import { NOT_REOPENED } from '@/components/terminal-pane/pty-connection/startup/cold-restore-resume-startup'
import type { HeldPaneReopenOutcome } from '@/store/terminals/ownership/newer-daemon-hold-state'

type RetainedBindingSession = Parameters<typeof armPaneOwnerRetry>[0] &
  Pick<ConnectPanePtySession, 'settlePaneAttachAttempt'>

/** Attach failed without proving the terminal exited: keep its recorded binding and retry later. */
export function retainRecordedTerminalBinding(
  session: RetainedBindingSession,
  generation: number,
  retry: () => Promise<HeldPaneReopenOutcome>
): HeldPaneReopenOutcome {
  armPaneOwnerRetry(session, generation, () => retry().then(({ reopened }) => reopened))
  session.settlePaneAttachAttempt?.('failed')
  return NOT_REOPENED
}
