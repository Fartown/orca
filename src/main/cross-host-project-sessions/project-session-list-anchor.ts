import type { z } from 'zod'
import type { ProjectSessionClientListParams } from '../../shared/rpc-contract/project-session-catalog-params'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { ProjectGroupingMember } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'

export type ProjectClientListAnchor = Pick<ProjectGroupingMember, 'rawHostId' | 'rawRepoId'>

export async function resolveProjectClientListAnchor(
  runtime: OrcaRuntimeService,
  params: z.infer<typeof ProjectSessionClientListParams>
): Promise<ProjectClientListAnchor> {
  if ('repoId' in params) {
    return { rawHostId: params.executionHostId, rawRepoId: params.repoId }
  }
  const target = await runtime.resolveRuntimeFileTarget(`id:${params.worktreeId}`)
  if (target.worktree.id !== params.worktreeId) {
    throw new OrchestrationError(
      'project_not_found',
      'The workspace is not in the local project catalog.',
      { effectsApplied: false }
    )
  }
  return { rawHostId: target.executionHostId, rawRepoId: target.worktree.repoId }
}
