import type { PtySpawnOperationState } from '../ipc/pty/spawn/spawn-operation-state'
import type { PtySpawnResult } from '../providers/pty/spawn-result'
import { recordTerminalLaunchStage, traceTerminalClaimOwnerLiveness } from './launch-trace'

// Spawn arguments are only read through launchEvidence's allowlist, so secrets never leave here.
type ProviderSpawnArgs = PtySpawnOperationState['args']

export function recordTerminalProviderDispatch(
  input: ProviderSpawnArgs,
  ptyId?: string,
  candidatePtyId?: string
): void {
  recordTerminalLaunchStage('provider-dispatch', { ...input, ptyId, candidatePtyId })
}

export function recordTerminalProviderResult(
  input: ProviderSpawnArgs,
  result: PtySpawnResult
): void {
  recordTerminalLaunchStage('provider-returned', {
    ...input,
    ptyId: result.id,
    incarnationId: result.incarnationId,
    isReattach: result.isReattach
  })
}

export function recordTerminalClaimResult(
  input: ProviderSpawnArgs,
  ensured: { owner: { ptyId: string }; disposition: unknown }
): void {
  recordTerminalLaunchStage('claim-result', {
    ...input,
    ptyId: ensured.owner.ptyId,
    disposition: ensured.disposition
  })
}

export function traceTerminalClaimOwner<Owner extends { ptyId: string }>(
  input: ProviderSpawnArgs,
  isLive: (owner: Owner) => Promise<boolean>
): (owner: Owner) => Promise<boolean> {
  return (owner) =>
    traceTerminalClaimOwnerLiveness({ ...input, candidatePtyId: owner.ptyId }, () => isLive(owner))
}

export function recordTerminalClaimCandidate(
  stage: 'stable-pane-contention' | 'claim-candidate',
  input: ProviderSpawnArgs,
  candidatePtyId: string | undefined
): void {
  recordTerminalLaunchStage(stage, { ...input, candidatePtyId })
}
