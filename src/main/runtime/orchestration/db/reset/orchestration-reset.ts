import { OrchestrationStore } from '../orchestration-store'
import { ORCHESTRATION_LEGACY_RUN_ID as LEGACY_RUN_ID } from '../../../../../shared/orchestration/orchestration-rpc-contract'
import { PROJECT_CLIENT_MAIL_RECEIPT_KIND } from '../../../../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { PROJECT_CLIENT_FIRST_MAIL_KIND } from '../../../../../shared/cross-host-project-sessions/project-mail-binding'
import {
  PROJECT_CLIENT_REPLY_KIND,
  PROJECT_PEER_REPLY_KIND,
  PROJECT_RETURN_MAIL_RECEIPT_KIND
} from '../../../../../shared/cross-host-project-sessions/project-mail-reply'
import { settleProjectPeerRepliesWithoutRoots } from '../../../../cross-host-project-sessions/project-peer-reply-queue'
import { bindProjectReturnReceiptsBeforeReset } from '../../../../cross-host-project-sessions/project-peer-reply-return'
import { clearWorkerMailCutoffs } from '../messages/worker-mail-cutoff'
import { notifyPeerMailQueued } from '../../federation/peer-mail/peer-mail-waiters'
import type { ResetRemovedWork } from '../../../../../shared/orchestration/orchestration-removed-work'
import {
  readRemovedWorkWatermark,
  summarizeRemovedWorkSince
} from './removed-orchestration-work-read'
import { OWE_REMOTE_RUN_CANCELS_SQL } from '../remote-owned/remote-run-links'

const TASK_RESET_PRESERVED_PROJECT_MAIL_KINDS = [
  PROJECT_CLIENT_FIRST_MAIL_KIND,
  PROJECT_CLIENT_MAIL_RECEIPT_KIND,
  PROJECT_CLIENT_REPLY_KIND,
  PROJECT_PEER_REPLY_KIND,
  PROJECT_RETURN_MAIL_RECEIPT_KIND
]
  .map((kind) => `'${kind}'`)
  .join(', ')

export class OrchestrationResetStore extends OrchestrationStore {
  /** Returns the removed-work watermark, read inside the transaction so the reply counts only this reset. */
  runResetTransaction(
    statements: string,
    {
      removesDispatches = false,
      beforeStatements,
      afterStatements
    }: {
      removesDispatches?: boolean
      beforeStatements?: () => void
      afterStatements?: () => void
    } = {}
  ): number {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      // Why unguarded: an error that ends the transaction must roll the whole reset back, not let the deletes autocommit.
      const watermark = readRemovedWorkWatermark(this.db)
      if (removesDispatches) {
        // Their paired coordinator learns of it from its queue, which the reset keeps.
        this.orchestration.peerRuns.queueRemovedPeerRunDispatches('reset on the server running it')
      }
      beforeStatements?.()
      this.db.exec(statements)
      afterStatements?.()
      this.db.exec('COMMIT')
      if (removesDispatches) {
        clearWorkerMailCutoffs(this.db)
        this.orchestration.workerStatusListener?.(null, 'deleted')
      }
      notifyPeerMailQueued(this.db)
      return watermark
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // A failed commit may already roll back; preserve the original error if rollback also fails.
      }
      throw error
    }
  }

  resetAll(): void {
    return this.notifyCrewAfter('resetAll', undefined, () => {
      // Keep receipts so a lost reset reply cannot replay the mutation.
      this.runResetTransaction(
        `
    ${OWE_REMOTE_RUN_CANCELS_SQL}
    DELETE FROM coordinator_runs;
    DELETE FROM worker_dock_delegations;
    DELETE FROM decision_gates;
    DELETE FROM remote_questions;
    DELETE FROM question_threads;
    DELETE FROM deliveries;
    DELETE FROM legacy_mail_receipts;
    DELETE FROM legacy_operation_receipts;
    DELETE FROM legacy_compatibility_principals;
    DELETE FROM legacy_adoptions;
    DELETE FROM federation_relay_items WHERE NOT (direction = 'to_home' AND dispatch_id IN (SELECT conversation_id FROM peer_runs))
      AND NOT (direction = 'to_home' AND kind = '${PROJECT_RETURN_MAIL_RECEIPT_KIND}' AND acked_at IS NOT NULL
        AND CASE WHEN json_valid(payload) THEN COALESCE(json_type(payload, '$.pairing') = 'object', 0) ELSE 0 END);
    DELETE FROM remote_dispatch_attachments;
    DELETE FROM federated_dispatches;
    DELETE FROM worker_terminal_archives;
    DELETE FROM worker_terminal_resources;
    DELETE FROM attempt_observation_facts;
    DELETE FROM structured_pointer_operations;
    DELETE FROM worker_dispatches;
    DELETE FROM worker_presence;
    DELETE FROM dispatch_contexts;
    DELETE FROM tasks;
    DELETE FROM messages;
    DELETE FROM message_dispatch_provenance;
    DELETE FROM redirected_mail_takes;
    DELETE FROM run_coordinator_handles;
    DELETE FROM runs;
    DELETE FROM removed_orchestration_work;
    INSERT INTO runs (id, objective, home_database, consumer_generation, legacy)
      VALUES ('${LEGACY_RUN_ID}', 'Legacy orchestration state (inspect only)', 'this_database', 0, 1);
  `,
        {
          removesDispatches: true,
          beforeStatements: () => bindProjectReturnReceiptsBeforeReset(this.orchestration)
        }
      )
      this.orchestration.hasAnyDispatchContextsCache = undefined
    })
  }

  resetTasks(): ResetRemovedWork | undefined {
    return this.notifyCrewAfter('resetTasks', undefined, () => {
      // Messages survive, and so do replies waiting for a paired Orca to pull them; close threads so orphaned questions cannot masquerade as generic replies.
      const watermark = this.runResetTransaction(
        `
    ${OWE_REMOTE_RUN_CANCELS_SQL}
    DELETE FROM coordinator_runs;
    DELETE FROM decision_gates;
    DELETE FROM remote_questions;
    UPDATE question_threads
      SET status = 'closed', closed_at = COALESCE(closed_at, datetime('now')), awaiting = NULL
      WHERE status = 'pending';
    DELETE FROM legacy_mail_receipts;
    DELETE FROM legacy_operation_receipts;
    DELETE FROM legacy_compatibility_principals;
    DELETE FROM legacy_adoptions;
    DELETE FROM federation_relay_items WHERE kind <> 'peer_mail'
      AND NOT (kind IN (${TASK_RESET_PRESERVED_PROJECT_MAIL_KINDS}) AND dispatch_id IN (
        SELECT conversation_id FROM peer_mail_conversations
        WHERE role = 'home' AND environment_id IS NULL AND conversation_id GLOB 'projectconv_*'
      ))
      AND NOT (direction = 'to_home' AND dispatch_id IN (SELECT conversation_id FROM peer_runs));
    DELETE FROM remote_dispatch_attachments;
    DELETE FROM federated_dispatches;
    DELETE FROM worker_terminal_archives;
    DELETE FROM worker_terminal_resources;
    DELETE FROM attempt_observation_facts;
    DELETE FROM structured_pointer_operations;
    DELETE FROM worker_dispatches;
    DELETE FROM worker_presence;
    DELETE FROM redirected_mail_takes;
    DELETE FROM dispatch_contexts;
    DELETE FROM tasks;
  `,
        { removesDispatches: true }
      )
      this.orchestration.hasAnyDispatchContextsCache = undefined
      return summarizeRemovedWorkSince(this.db, watermark)
    })
  }

  resetMessages(): void {
    return this.notifyCrewAfter('resetMessages', undefined, () => {
      // Keep relay rows for contiguous cross-server cursors; drop pointer operations whose deleted message batch no longer exists.
      this.runResetTransaction(
        `
    DELETE FROM legacy_mail_receipts;
    DELETE FROM question_threads;
    DELETE FROM deliveries;
    DELETE FROM messages;
    DELETE FROM message_dispatch_provenance;
    DELETE FROM redirected_mail_takes;
    DELETE FROM structured_pointer_operations;
    DELETE FROM worker_dock_delegations;
  `,
        { afterStatements: () => settleProjectPeerRepliesWithoutRoots(this.orchestration) }
      )
    })
  }
}
