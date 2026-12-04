import { parseAppSshPtyId } from '../../shared/remote-runtime/ssh/ssh-pty-id'
import {
  type TerminalProcessInspection,
  isClientOnlyUnverifiableInspection
} from '../../shared/terminal/pty/lifecycle/terminal-process-inspection'

export function foregroundObservationForHandle(
  inspection: TerminalProcessInspection,
  ptyId: string,
  terminalSelector: string
): TerminalProcessInspection {
  if (isClientOnlyUnverifiableInspection(inspection)) {
    return inspection
  }
  const evidence = inspection.foregroundProcessEvidence
  // The runtime handle is the request identity on this wire; keep the
  // host-owned leaf PTY id out of the client-facing comparison.
  const relayPtyId = parseAppSshPtyId(ptyId)?.relayPtyId
  const evidenceBelongsToLeaf =
    evidence !== undefined && (evidence.ptyId === ptyId || evidence.ptyId === relayPtyId)
  const observation = inspection.foregroundObservation
  const observationBelongsToLeaf =
    observation !== undefined && (observation.ptyId === ptyId || observation.ptyId === relayPtyId)
  return {
    ...inspection,
    ...(evidenceBelongsToLeaf
      ? { foregroundProcessEvidence: { ...evidence, ptyId: terminalSelector } }
      : {}),
    ...(observationBelongsToLeaf
      ? { foregroundObservation: { ...observation, ptyId: terminalSelector } }
      : {})
  }
}
