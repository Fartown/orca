// The owner's read mark for a pane on a paired server. The server keeps one set of marks for every
// device, so a session read from this computer or from a phone counts the same.
import type { DescribedRelayHost } from '../runtime/mobile-desktop-relay/mobile-relay-host-descriptions'
import { SERVER_FETCH_TIMEOUT_MS } from '../runtime/mobile-desktop-relay/server-worktree-fetch'
import { AGENT_ACTIVITY_MARKS_METHOD } from '../../shared/rpc-contract/agent-activity/agent-activity-marks-params'
import { remoteSessionReadMark } from '../../shared/session-status-bot-wake/remote-session-rows'
import type { RemoteSessionHosts } from './remote-session-hosts'

/** Undefined when the pane was never read or the server answers no marks (an older server); the
 *  caller reads only a server in contact and this never retries. */
export async function readRemoteSessionMark(
  hosts: Pick<RemoteSessionHosts, 'call'>,
  host: DescribedRelayHost,
  paneKey: string
): Promise<number | undefined> {
  const response = await hosts
    .call(
      host,
      AGENT_ACTIVITY_MARKS_METHOD,
      {},
      { timeoutMs: SERVER_FETCH_TIMEOUT_MS, expected: host.identity }
    )
    .catch(() => null)
  return response?.ok ? remoteSessionReadMark(response.result, paneKey) : undefined
}
