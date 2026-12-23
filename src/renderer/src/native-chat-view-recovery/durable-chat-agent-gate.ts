import { useAppStore } from '@/store'
import { isCodexFamilyAgent } from '../../../shared/trae-agent/codex-family'
import {
  isRemoteRuntimePtyId,
  parseRemoteRuntimePtyId
} from '../../../shared/remote-runtime/remote-runtime-pty-id'
import { lastVerifiedRuntimeStatus } from '../../../shared/remote-runtime/host-status/runtime-host-status'
import { parseAppSshPtyId } from '../../../shared/remote-runtime/ssh/ssh-pty-id'
import { DURABLE_CHAT_TRAE_COMPOSER_CAPABILITY } from '../../../shared/native-chat-view-recovery/durable-chat-submit'

/** Whether a chat send to this PTY goes through durable submit. A paired host that predates TRAE's
 *  durable submit would reject it as stale, and durable submit refuses legacy `ssh:` relay
 *  terminals, so a TRAE pane on either keeps the plain send. Codex keeps its existing gate. */
export function durableChatServesAgent(agent: string, ptyId: string): boolean {
  if (!isCodexFamilyAgent(agent)) {
    return false
  }
  if (agent !== 'trae') {
    return true
  }
  if (parseAppSshPtyId(ptyId)) {
    return false
  }
  if (!isRemoteRuntimePtyId(ptyId)) {
    return true
  }
  const environmentId = parseRemoteRuntimePtyId(ptyId)?.environmentId
  if (!environmentId) {
    return false
  }
  const entry = useAppStore.getState().runtimeStatusByEnvironmentId.get(environmentId)
  return (
    lastVerifiedRuntimeStatus(entry)?.capabilities?.includes(
      DURABLE_CHAT_TRAE_COMPOSER_CAPABILITY
    ) === true
  )
}
