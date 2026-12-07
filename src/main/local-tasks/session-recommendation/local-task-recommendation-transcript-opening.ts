import { isReverseLookupUnavailable } from '../../agent-hooks/identity/agent-identity-worker-protocol'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import {
  canReadWorkerTranscript,
  readWorkerTranscript
} from '../../runtime/orchestration/workers/transcripts/worker-transcript-read'

export type LocalTaskTranscriptTurn = { user: string; reply?: string }

/** One turn per user message, carrying the turn's last assistant text as its conclusion. */
export function localTaskTranscriptTurns(
  messages: readonly { role: string; text: string }[]
): LocalTaskTranscriptTurn[] {
  const turns: LocalTaskTranscriptTurn[] = []
  for (const message of messages) {
    if (message.role === 'user') {
      turns.push({ user: message.text })
    } else if (message.role === 'assistant' && message.text.trim()) {
      const current = turns.at(-1)
      if (current) {
        current.reply = message.text
      }
    }
  }
  return turns
}

/** The opening turns, then the newest page; the opening stops where the newest page begins. */
export function joinLocalTaskTranscriptOpening(
  opening: readonly LocalTaskTranscriptTurn[],
  newest: readonly LocalTaskTranscriptTurn[]
): LocalTaskTranscriptTurn[] {
  const first = newest[0]?.user
  const overlap = first === undefined ? -1 : opening.findIndex((turn) => turn.user === first)
  return [...(overlap === -1 ? opening : opening.slice(0, overlap)), ...newest]
}

type TranscriptMessage = Extract<
  Awaited<ReturnType<typeof readWorkerTranscript>>,
  { ok: true }
>['messages'][number]

function messageText(message: TranscriptMessage): string {
  return message.blocks
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter((part) => part.length > 0)
    .join('\n')
    .trim()
}

/**
 * The first page of a terminal agent's transcript, from the same hook-reported file the newest
 * read trusts. Why: a long session's newest page holds only its last turns, while the goal that
 * names its task was set in the first ones.
 */
export async function readLocalTaskTranscriptOpening(
  runtime: OrcaRuntimeService,
  orcaSessionId: string,
  limit: number
): Promise<LocalTaskTranscriptTurn[]> {
  const source = await agentHookServer.terminalAgentTranscriptSource(orcaSessionId, () =>
    runtime.readLocalSleepingAgentSessions()
  )
  if (!source || isReverseLookupUnavailable(source) || !canReadWorkerTranscript(source.key.agent)) {
    return []
  }
  const page = await readWorkerTranscript({
    agent: source.key.agent,
    sessionId: source.providerSession.id,
    transcriptPath: source.providerSession.transcriptPath,
    ...(source.key.wslDistro ? { wslDistro: source.key.wslDistro } : {}),
    offset: 0,
    limit
  })
  return page.ok
    ? localTaskTranscriptTurns(
        page.messages.map((message) => ({ role: message.role, text: messageText(message) }))
      )
    : []
}
