import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import type { ProjectMailScopeVerdict } from '../../shared/cross-host-project-sessions/project-mail-scope'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  currentProjectMailMemberRef,
  prepareProjectMailWorkspace,
  readProjectMailRecipient
} from './project-mail-current-workspace'
import type { projectClientSessionMatches } from './project-client-session-snapshot'

export async function checkProjectClientMailScope(
  runtime: OrcaRuntimeService,
  checks: readonly ProjectMailBinding[],
  matches: ReturnType<typeof projectClientSessionMatches>,
  grantRevision: number,
  signal: AbortSignal
): Promise<ProjectMailScopeVerdict[]> {
  const db = runtime.getOrchestrationDb()
  const verdicts: ProjectMailScopeVerdict[] = []
  for (const binding of checks) {
    signal.throwIfAborted()
    if (binding.grantRevision !== grantRevision) {
      continue
    }
    const dboxMatches = matches.get(binding.mini.memberRef)?.dboxMatches
    if (!dboxMatches?.some(({ memberRef }) => memberRef === binding.dbox.memberRef)) {
      verdicts.push({ binding, reason: 'project_out_of_scope' })
      continue
    }
    try {
      const prepared = await prepareProjectMailWorkspace(runtime, db, binding.mini.address)
      const recipient = readProjectMailRecipient(
        runtime,
        db,
        binding.mini.address,
        binding.mini.orcaSessionId
      )
      if (recipient.kind === 'rejected') {
        verdicts.push({ binding, reason: recipient.reason })
        continue
      }
      const memberRef = currentProjectMailMemberRef(runtime, prepared, recipient)
      if (memberRef !== undefined && memberRef !== binding.mini.memberRef) {
        verdicts.push({ binding, reason: 'project_out_of_scope' })
      }
    } catch {
      // An unavailable route or execution host cannot confirm a permanent outcome.
    }
  }
  return verdicts
}
