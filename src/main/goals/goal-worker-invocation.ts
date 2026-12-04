import { devNull } from 'node:os'
import { isBunCompiledExecutable } from '../../shared/runtime/bun-compiled-executable'

export function goalWorkerInvocation(args: string[], overrides?: NodeJS.ProcessEnv) {
  const standalone = isBunCompiledExecutable()
  return {
    args: standalone ? [`--config=${devNull}`, '--no-env-file', ...args] : args,
    env: {
      ...process.env,
      ...overrides,
      ELECTRON_RUN_AS_NODE: '1',
      ORCA_GOAL_DETACHED: '1',
      ...(standalone ? { BUN_BE_BUN: '1' } : {})
    }
  }
}
