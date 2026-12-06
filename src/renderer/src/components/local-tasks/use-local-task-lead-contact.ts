import { useMemo } from 'react'
import type { LocalTaskSessionLink } from '../../../../shared/local-tasks/local-task-link-types'
import { useLocalTaskLeadInContact } from '@/local-tasks/local-task-session-execution-contact'
import { useLocalTaskHostLabel } from './LocalTaskHostLabel'
import type { LocalTaskRowWorkspace } from './LocalTaskRowFacts'

/**
 * The workspace a row's contact notes speak for: its lead session's own host when the session runs
 * elsewhere (a manual or recommended link), else the task's workspace. Only for offline and
 * unverifiable copy; the workspace and host columns keep the task's own.
 */
export function useLocalTaskLeadContact(
  workspace: LocalTaskRowWorkspace,
  lead: LocalTaskSessionLink | null
): LocalTaskRowWorkspace {
  const inContact = useLocalTaskLeadInContact(lead)
  const hostLabel = useLocalTaskHostLabel(
    lead?.hostId ?? null,
    lead?.executionOrigin?.hostLabel ?? null
  )
  return useMemo(() => {
    if (!lead || inContact === null) {
      return workspace
    }
    const elsewhere = lead.hostId !== workspace.hostId
    return {
      ...workspace,
      hostId: lead.hostId,
      hostLabel: elsewhere ? hostLabel : workspace.hostLabel,
      inContact
    }
  }, [workspace, lead, inContact, hostLabel])
}
