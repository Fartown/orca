import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { settleRemovedProjectClientMail } from './project-client-mail-queue'

export function settleProjectClientDeviceMail(
  runtime: OrcaRuntimeService,
  isRemoved: (deviceId: string) => boolean
): void {
  try {
    const db = runtime.getExistingOrchestrationDb()
    if (!db) {
      return
    }
    const notices = settleRemovedProjectClientMail(db, ({ deviceId }) => isRemoved(deviceId))
    for (const notice of notices) {
      runtime.notifyMessageArrived(notice.to_handle, notice.type)
    }
  } catch (error) {
    console.warn('[project-sessions] Project mail pairing cleanup failed:', error)
  }
}
