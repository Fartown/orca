import type { PtySpawnOperationState } from '../ipc/pty/spawn/spawn-operation-state'
import type { PtySpawnResult } from '../providers/pty/spawn-result'
import { recordTerminalLaunchStage, traceTerminalClaimOwnerLiveness } from './launch-trace'

/** A callback that records its stage, then runs the caller's own step. */
export function recordTerminalLaunchStageBefore(
  stage: Parameters<typeof recordTerminalLaunchStage>[0],
  input: ProviderSpawnArgs,
  then: () => void
): () => void {
  return () => {
    recordTerminalLaunchStage(stage, input)
    then()
  }
}

// Spawn arguments are only read through launchEvidence's allowlist, so secrets never leave here.
type ProviderSpawnArgs = PtySpawnOperationState['args']

type ProviderSpawn = (
  provider: PtySpawnOperationState['provider'],
  options: PtySpawnOperationState['spawnOptions']
) => Promise<PtySpawnResult>

/** Records the dispatch, then the physical result only when the provider returned one. */
export async function traceTerminalProviderSpawn(
  ctx: Pick<PtySpawnOperationState, 'args' | 'provider' | 'spawnOptions'>,
  ptyId: string | undefined,
  spawn: ProviderSpawn = (provider, options) => provider.spawn(options)
): Promise<PtySpawnResult> {
  recordTerminalLaunchStage('provider-dispatch', { ...ctx.args, ptyId, candidatePtyId: undefined })
  const result = await spawn(ctx.provider, ctx.spawnOptions)
  recordTerminalLaunchStage('provider-returned', {
    ...ctx.args,
    ptyId: result.id,
    incarnationId: result.incarnationId,
    isReattach: result.isReattach
  })
  return result
}

export function recordTerminalClaimResult<
  Ensured extends { owner: { ptyId: string }; disposition: unknown }
>(input: ProviderSpawnArgs, ensured: Ensured): Ensured {
  recordTerminalLaunchStage('claim-result', {
    ...input,
    ptyId: ensured.owner.ptyId,
    disposition: ensured.disposition
  })
  return ensured
}

export function traceTerminalClaimOwner<Owner extends { ptyId: string }>(
  input: ProviderSpawnArgs,
  isLive: (owner: Owner) => Promise<boolean>
): (owner: Owner) => Promise<boolean> {
  return (owner) =>
    traceTerminalClaimOwnerLiveness({ ...input, candidatePtyId: owner.ptyId }, () => isLive(owner))
}

export function recordTerminalClaimCandidate(
  input: ProviderSpawnArgs,
  candidate: { ptyId: string } | null | undefined
): void {
  recordTerminalLaunchStage('claim-candidate', { ...input, candidatePtyId: candidate?.ptyId })
}

export function recordTerminalPaneContention(
  input: ProviderSpawnArgs,
  candidate: { ptyId: string }
): void {
  recordTerminalLaunchStage('stable-pane-contention', { ...input, candidatePtyId: candidate.ptyId })
}
