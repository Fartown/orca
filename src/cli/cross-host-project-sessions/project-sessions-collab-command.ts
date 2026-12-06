import type { ProjectSessionGrantListRow } from '../../shared/rpc-contract/project-session-grant-params'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'

export const listProjectSessionSharing: CommandHandler = async ({ client, json }) => {
  if (client.isRemote) {
    throw new RuntimeClientError(
      'invalid_argument',
      'List project session sharing from the local Orca profile.'
    )
  }
  const response = await client.call<{ servers: ProjectSessionGrantListRow[] }>(
    'projectSessions.collabList',
    undefined,
    { skipUsageRecord: true }
  )
  printResult(response, json, ({ servers }) => {
    const rows = servers.map((server) => {
      const name = escapeTerminalControlCharacters(server.name, true)
      const id = escapeTerminalControlCharacters(server.environmentId, true)
      const state = server.enabled ? 'Sharing enabled' : 'Sharing disabled'
      const pending = server.pendingRevokeRevision === null ? '' : ' (revoke pending)'
      return `${name} (${id}): ${state}${pending}`
    })
    return rows.length ? rows.join('\n') : 'No paired servers.'
  })
}
