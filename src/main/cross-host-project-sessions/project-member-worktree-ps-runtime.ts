import { RuntimeChatWorkerEvents } from '../runtime/orchestration/workers/turn-stops/chat-worker-runtime-events'
import type { ResolvedWorktreeSnapshot } from '../runtime/workspaces/catalog/runtime-resolved-worktree-cache'
import { dropNonProjectMemberRows, projectMemberWorktrees } from './project-member-worktree-scope'

// Why a class in the runtime chain: worktree.ps sits at its line budget, so the seam is calls only.
export abstract class OrcaRuntimeWithProjectMemberScope extends RuntimeChatWorkerEvents {
  /** Inside a project-member scope, drops other worktrees before their PTY evidence is read. */
  protected includeProjectMember(snapshot: ResolvedWorktreeSnapshot): ResolvedWorktreeSnapshot {
    const worktrees = projectMemberWorktrees(snapshot.worktrees)
    return worktrees === snapshot.worktrees ? snapshot : { ...snapshot, worktrees }
  }

  /** Folder workspaces and metadata-hosted rows never pass the worktree filter; drop them here. */
  protected projectMemberRows<T extends { hostId?: string; repoId: string }>(
    rows: Map<string, T>
  ): Map<string, T> {
    dropNonProjectMemberRows(rows)
    return rows
  }
}
