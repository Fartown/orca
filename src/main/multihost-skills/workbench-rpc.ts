import { isAbsolute, join } from 'node:path'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { defineMethod } from '../runtime/rpc/core'
import {
  isWorkbenchRead,
  type WorkbenchRpcParams
} from '../../shared/multihost-skills/workbench-rpc'
import type { WorkbenchRequest } from '../../shared/multihost-skills/workbench-contract'

async function runWorkbenchRpc(
  params: { workspaceId?: string; request: WorkbenchRequest },
  runtime: Pick<OrcaRuntimeService, 'showManagedWorktree'>,
  access: 'read' | 'write'
) {
  if (isWorkbenchRead(params.request) !== (access === 'read')) {
    throw new Error('The requested Skills operation requires a different permission.')
  }
  let workspacePath: string | undefined
  if (params.workspaceId) {
    // The same workspace ID can exist on several hosts. Only this server's catalog may authorize its files.
    const worktree = await runtime.showManagedWorktree(`id:${params.workspaceId}`, 'local')
    if (worktree.id !== params.workspaceId || !isAbsolute(worktree.path)) {
      throw new Error('Workspace is unavailable on this Skills host.')
    }
    workspacePath = worktree.path
  }
  const { runSkillWorkbench } = await import('./workbench-service')
  return runSkillWorkbench(params.request, {
    workspacePath,
    stateDirectory: join(getCanonicalUserDataPath(), 'skill-installs')
  })
}

export function workbenchRpcMethods(paramsSchema: typeof WorkbenchRpcParams) {
  return [
    defineMethod({
      name: 'skills.workbenchRead',
      permission: 'workspace',
      params: paramsSchema,
      handler: (params, { runtime }) => runWorkbenchRpc(params, runtime, 'read')
    }),
    defineMethod({
      name: 'skills.workbenchWrite',
      permission: 'skills-admin',
      params: paramsSchema,
      handler: (params, { runtime }) => runWorkbenchRpc(params, runtime, 'write')
    })
  ] as const
}
