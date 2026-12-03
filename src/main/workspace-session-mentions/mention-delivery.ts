import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { mentionPartySchema, partyBinding, terminalMentionParty } from './mention-parties'
import { MENTION_MESSAGE_PREFIX } from './mention-sender'

const readers = new WeakMap<OrchestrationDb, (id: string) => boolean>()

/** Recheck custody when a busy terminal eventually takes its mail. An old pane handle may then hold a different agent. */
export function bindMentionMailbox(
  db: OrchestrationDb,
  runtime: Parameters<typeof terminalMentionParty>[0]
): void {
  const current = (id: string): boolean => {
    const json = db.db
      .prepare('SELECT recipient FROM workspace_mentions WHERE message_id=?')
      .get(id)?.recipient
    if (typeof json !== 'string') {
      return false
    }
    const saved = mentionPartySchema.parse(JSON.parse(json))
    if (saved.generation === null) {
      return true
    }
    const party = terminalMentionParty(runtime, saved.worktreeId, saved.paneKey)
    return party !== null && partyBinding(party) === partyBinding(saved)
  }
  readers.set(db, current)
  db.db.function('workspace_mention_current', (id) =>
    typeof id === 'string' && current(id) ? 1 : 0
  )
}

export function canTakeWorkspaceMention(db: OrchestrationDb, id: string): boolean {
  return !id.startsWith(MENTION_MESSAGE_PREFIX) || readers.get(db)?.(id) === true
}

/** Only a physical terminal's reusable address needs the additional predicate; its normal SQL index still selects the mailbox. */
export function mentionDeliveryClause(db: OrchestrationDb, handle: string): string {
  if (!handle.startsWith('term_')) {
    return ''
  }
  return readers.has(db)
    ? " AND CASE WHEN id GLOB 'msg_mention_*' THEN workspace_mention_current(id) ELSE 1 END"
    : " AND id NOT GLOB 'msg_mention_*'"
}
