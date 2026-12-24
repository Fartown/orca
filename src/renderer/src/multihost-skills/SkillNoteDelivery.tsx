import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { sendStructuredAgentSessionMessage } from '@/components/native-chat/session/structured/delivery/structured-agent-session-message-sender'
import { findActiveRuntimeTerminal } from '@/lib/agent-session/messaging/terminal/active-agent-note-target'
import { sendPromptWithGuardedPasteAndEnter } from '@/lib/agent-session/messaging/terminal/active-agent-note-send-delivery'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { structuredAgentSessionIdFromTabId } from '../../../shared/agent-session/view/structured-agent-session-tab-id'
import type {
  AgentConversationRow,
  AgentListResult
} from '../../../shared/agent-conversations/agent-conversation-contracts'
import { getReachableSkillTarget } from './skill-host-client'
import { failureText, type SkillLocation, type SkillNote } from './skill-workbench-state'

export function SkillNoteDelivery({
  location,
  name,
  notes
}: {
  location: SkillLocation
  name: string
  notes: SkillNote[]
}) {
  const t = useTranslate()
  const [agents, setAgents] = useState<AgentConversationRow[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const { host } = location
  const params = location.scope === 'project' ? { worktreeId: location.workspaceId } : {}
  const stillReachable = () => {
    getReachableSkillTarget(host)
    return true
  }
  const guard = {
    expectedEnvironmentPairingRevision: host.pairingRevision,
    beforeSend: stillReachable
  }
  const list = async () => {
    const result = await callRuntimeRpc<AgentListResult>(
      getReachableSkillTarget(host),
      'agent.list',
      params,
      { wake: false, ...guard }
    )
    return result.agents.filter((row) => row.hostId === 'local' && row.orcaSessionId)
  }
  const open = async () => {
    setBusy(true)
    setNotice('')
    setAgents([])
    try {
      setAgents(await list())
    } catch (error) {
      setNotice(failureText(error))
    }
    setBusy(false)
  }
  const deliver = async (row: AgentConversationRow) => {
    const target = getReachableSkillTarget(host)
    const place = (await list()).find(
      (a) =>
        a.orcaSessionId === row.orcaSessionId &&
        a.paneKey === row.paneKey &&
        a.worktreeId === row.worktreeId
    )
    const pane = parsePaneKey(row.paneKey)
    if (!place || !pane) {
      throw new Error(
        t('multihostSkills.sessionGone', 'The selected agent session is no longer available.')
      )
    }
    const prompt = [
      `${name} · ${host.label}`,
      ...notes.map((note) => {
        const version = note.version ? ` @ ${note.version.slice(0, 12)}` : ''
        const anchor = `${note.path} L${note.line}–${note.endLine} · ${note.source}${version}`
        return [anchor, note.quote, note.comment].join('\n')
      })
    ].join('\n\n')
    stillReachable()
    const chat = row.kind === 'chat' ? structuredAgentSessionIdFromTabId(pane.tabId) : null
    let delivered = false
    if (chat) {
      const receipt = sendStructuredAgentSessionMessage({
        target,
        sessionId: chat,
        text: prompt,
        callerKeepsText: true
      })
      delivered = (await receipt?.outcome) === 'recorded'
    } else if (row.kind === 'terminal') {
      const terminal = await findActiveRuntimeTerminal(target, row.worktreeId, pane, 8000, guard)
      if (terminal) {
        delivered =
          (
            await sendPromptWithGuardedPasteAndEnter(target, terminal, prompt, {
              allowLegacyFallback: false,
              submit: true,
              beforeReadiness: stillReachable,
              beforeTerminalSend: stillReachable
            })
          ).status === 'sent'
      }
    }
    return delivered
      ? t('multihostSkills.notesSent', 'Notes sent to {{agent}}.', {
          agent: row.title || row.agent || row.orcaSessionId
        })
      : t(
          'multihostSkills.sendUnconfirmed',
          'Delivery could not be confirmed. Check the selected session.'
        )
  }
  const send = async (row: AgentConversationRow) => {
    setBusy(true)
    setNotice('')
    try {
      setNotice(await deliver(row))
    } catch (error) {
      setNotice(failureText(error))
    }
    setBusy(false)
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DropdownMenu
        onOpenChange={(shown) => {
          if (shown) {
            void open()
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            disabled={!host.reachable || !host.workbenchSupported}
          >
            {t('multihostSkills.sendNotes', 'Send notes to agent')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {agents.map((row) => (
            <DropdownMenuItem key={row.paneKey} disabled={busy} onSelect={() => void send(row)}>
              {row.title || row.agent} · {row.workspace}
            </DropdownMenuItem>
          ))}
          {!agents.length && (
            <DropdownMenuItem disabled>
              {busy
                ? t('multihostSkills.loading', 'Loading…')
                : t('multihostSkills.noAgents', 'No open agent sessions on this host')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <span role="status" className="text-xs">
        {notice}
      </span>
    </div>
  )
}
