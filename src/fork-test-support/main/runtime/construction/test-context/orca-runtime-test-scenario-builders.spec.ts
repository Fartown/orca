import './runtime-test-module-registration.spec'
import { OrcaRuntimeService } from '../../../../../main/runtime/orca-runtime'
import type { TerminalSideEffectBatch } from '../../../../../shared/terminal/output/terminal-side-effect-facts'
import { store } from './orca-runtime-test-fixtures.spec'

export function createSideEffectRuntime(
  checkHookAgentPresence?: (paneKey: string) => Promise<'live' | 'unverifiable' | 'exited' | null>
): {
  runtime: OrcaRuntimeService
  batches: TerminalSideEffectBatch[]
} {
  const batches: TerminalSideEffectBatch[] = []
  const runtime = new OrcaRuntimeService(store, undefined, {
    onTerminalSideEffects: (batch) => batches.push(batch),
    checkHookAgentPresence
  })
  return { runtime, batches }
}
