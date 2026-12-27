import { app } from 'electron'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { mainProcessState as state } from './main-process-state'

let unregister: (() => void) | null = null

/** Composed after the local PTY startup, torn down on quit. */
export function startGoalFeatureForMainProcess(): void {
  const runtime = state.core.runtime
  const store = state.store
  if (!runtime || !store) {
    throw new Error('Goal feature dependencies must be initialized before runtime launch')
  }
  const ready = state.localPtyStartupReady.then(async () => {
    // The app entry imports this file, so the goal service (hook server, RPC methods) loads only now.
    const [{ resolveGoalDriverEntry }, { registerRuntimeGoals }] = await Promise.all([
      import('../goals/goal-driver-launch'),
      import('../goals/goal-runtime-registration')
    ])
    const entryPath = resolveGoalDriverEntry({
      env: process.env,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath()
    })
    unregister?.()
    unregister = registerRuntimeGoals({
      runtime,
      store,
      entryPath,
      userDataPath: getCanonicalUserDataPath()
    })
    if (!entryPath) {
      console.warn('[goals] driver bundle missing; run `pnpm build:goal-driver` to enable goals')
    }
  })
  if (state.serveOptions) {
    // Serve awaits this before binding RPC, so a client never reaches a host without goals.
    state.localPtyStartupReady = ready
  } else {
    void ready
  }
}

export function stopGoalFeatureForMainProcess(): void {
  unregister?.()
  unregister = null
}
