import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { useLocalTaskSessionInContact } from '@/local-tasks/local-task-session-execution-contact'
import { normalizeExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { projectGroupIdFromRepoId } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { LocalTaskSessionLink } from '../../../../shared/local-tasks/local-task-link-types'
import { useLocalTaskHostLabel } from './LocalTaskHostLabel'

/** Where a linked session itself runs; a manual or recommended link may be outside its task's workspace. */
export type LocalTaskSessionPlace = {
  name: string | null
  folder: boolean
  hostId: string
  hostLabel: string
  inContact: boolean
}

export function useLocalTaskSessionPlace(session: LocalTaskSessionLink): LocalTaskSessionPlace {
  const hostId = normalizeExecutionHostId(session.hostId) ?? undefined
  const known = (state: AppState) =>
    session.worktreeId ? state.getKnownWorktreeById(session.worktreeId, hostId) : undefined
  // Why two primitives: a selector must not hand back a fresh object on every store change.
  const name = useAppStore((state) => {
    const worktree = known(state)
    return worktree ? worktree.displayName || worktree.branch || null : null
  })
  const folder = useAppStore((state) => projectGroupIdFromRepoId(known(state)?.repoId) !== null)
  const inContact = useLocalTaskSessionInContact(session)
  const hostLabel = useLocalTaskHostLabel(session.hostId, session.executionOrigin?.hostLabel)
  return {
    name,
    folder,
    hostId: session.hostId,
    hostLabel,
    inContact
  }
}
