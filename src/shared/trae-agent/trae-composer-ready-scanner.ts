import { createCodexComposerReadyScanner } from '../agent-launch/startup/readiness/codex-composer-ready-scanner'

/** TRAE CLI's OSC 7501 `app` id; its idle report arrives exactly when the `❯` composer takes input. */
export const TRAE_PROGRAM_STATUS_APP = 'traecli'

// TRAE draws `❯`, never Codex's `›`, so only its own idle report can mark the composer ready.
export function createTraeComposerReadyScanner(): {
  observe: (data: string) => { ready: boolean }
} {
  return createCodexComposerReadyScanner(TRAE_PROGRAM_STATUS_APP)
}
