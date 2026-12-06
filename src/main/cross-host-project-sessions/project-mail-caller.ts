import { formatOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { isProjectMailTerminalAddress } from '../../shared/cross-host-project-sessions/project-mail-address'
import type { OrchestrationCompatibilityEvidence } from '../../shared/orchestration/orchestration-compatibility-evidence'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEntryCaller } from '../runtime/orchestration/addressing/orchestration-caller-identity'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  readProjectMailRecipient,
  type ProjectMailRecipient
} from './project-mail-current-workspace'

export type ProjectMailCallerInput = {
  orchestrationCaller?: OrchestrationEntryCaller
  from?: string
  compatibilityEvidence?: OrchestrationCompatibilityEvidence
  pairedDeviceId?: string
}

function callerRequired(): never {
  throw new OrchestrationError(
    'project_mail_caller_required',
    'Run this command from the local chat or terminal agent that owns the project mailbox.',
    { effectsApplied: false }
  )
}

export function requireProjectMailCaller(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  input: ProjectMailCallerInput,
  expected?: Pick<ProjectMailRecipient, 'to'> & { orcaSessionId?: string }
): ProjectMailRecipient {
  const { orchestrationCaller: caller, from, compatibilityEvidence: evidence } = input
  const address = caller?.address ?? from
  if (
    input.pairedDeviceId !== undefined ||
    caller?.kind === 'peer' ||
    !address ||
    (from !== undefined && from !== address) ||
    (expected !== undefined && expected.to !== address) ||
    (caller
      ? caller.terminalHandle !== null || address !== formatOrcaSessionAddress(caller.orcaSessionId)
      : !isProjectMailTerminalAddress(address) ||
        (evidence?.terminalHandle !== undefined && evidence.terminalHandle !== address))
  ) {
    callerRequired()
  }
  const recipient = readProjectMailRecipient(runtime, db, address, expected?.orcaSessionId)
  if (recipient.kind !== 'recipient') {
    if (recipient.reason === 'managed_worker') {
      throw new OrchestrationError(
        'project_mail_managed_worker',
        'A managed Worker uses its Dispatch mailbox.',
        { effectsApplied: false }
      )
    }
    callerRequired()
  }
  if (caller) {
    if (
      recipient.sessionId !== caller.sessionId ||
      recipient.location.workspaceId !== caller.workspaceId
    ) {
      callerRequired()
    }
  } else if (
    !recipient.terminal ||
    (evidence?.paneKey !== undefined && evidence.paneKey !== recipient.terminal.paneKey) ||
    (evidence?.launchToken !== undefined &&
      !runtime.verifyOrchestrationCompatibilityCaller(evidence, {
        currentRuntimeLaunchSufficient: true
      }))
  ) {
    callerRequired()
  }
  return recipient
}

export function sameProjectMailCaller(
  initial: ProjectMailRecipient,
  current: ProjectMailRecipient
): boolean {
  return (
    initial.to === current.to &&
    initial.sessionId === current.sessionId &&
    initial.location.workspaceId === current.location.workspaceId &&
    initial.location.executionHostId === current.location.executionHostId &&
    initial.terminal?.paneKey === current.terminal?.paneKey &&
    initial.terminal?.processIncarnation === current.terminal?.processIncarnation &&
    initial.terminal?.orcaSessionId === current.terminal?.orcaSessionId
  )
}
