// A run's result into its event's thread: a local source's through its provider on this machine,
// any other through Orca Cloud.
import {
  cloudConversation,
  type ConnectorTurnFor
} from '../../shared/connectors/connector-cloud-contract'
import type { ConnectorCloud } from '../connector-cloud/connector-cloud'
import type { ConnectorResult } from '../connector-cloud/connector-cloud-request'
import type { ConversationKey } from '../external-conversations/external-conversation-types'
import { replyInLocalThread } from './local-thread-replies'

/** Null when the thread is the cloud's and Orca Cloud is not connected. */
export function replyRunResultInThread(
  cloud: Pick<ConnectorCloud, 'reply'> | null | undefined,
  conversation: ConversationKey,
  replyId: string,
  text: string,
  turnFor: ConnectorTurnFor
): Promise<ConnectorResult<{ notices?: string[] }>> | null {
  const cloudThread = cloudConversation(conversation)
  if (cloudThread) {
    return (
      cloud?.reply({ replyId, conversation: cloudThread, turnId: Date.now(), text, turnFor }) ??
      null
    )
  }
  return replyInLocalThread({ conversation, replyId, kind: 'result', text }).then((posted) =>
    posted?.ok
      ? { ok: true, value: {} }
      : {
          ok: false,
          status: null,
          error: posted?.error ?? 'not_a_cloud_conversation',
          retryAfterMs: null
        }
  )
}
