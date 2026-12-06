import { getMatchingRemoteRuntimeSharedControl } from '../ipc/runtime-environments/connections/runtime-environment-request-connections'
import { isRuntimeEnvironmentManuallyDisconnected } from '../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'

/** Borrow the current authenticated socket without taking ownership of the connection. */
export function captureReadyRemoteRuntimeSharedControl(environmentId: string, pairingKey: string) {
  const connection = getMatchingRemoteRuntimeSharedControl(environmentId, pairingKey)
  if (!connection) {
    return null
  }
  const ready = () =>
    connection === getMatchingRemoteRuntimeSharedControl(environmentId, pairingKey) &&
    connection.isReady() &&
    !isRuntimeEnvironmentManuallyDisconnected(environmentId)
  if (!ready()) {
    return null
  }
  const assertReady = connection.socketGeneration.captureReady(ready)
  return {
    connection,
    isCurrent: (): boolean => {
      try {
        assertReady()
        return true
      } catch {
        return false
      }
    }
  }
}
