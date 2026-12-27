import { isAbsolute, join } from 'node:path'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { defineMethod, type RpcContext } from '../runtime/rpc/core'
import {
  isWorkbenchRead,
  type WorkbenchWireParams,
  type WorkbenchRpcParams
} from '../../shared/multihost-skills/workbench-rpc'
import {
  WorkbenchRequestSchema,
  type WorkbenchRequest
} from '../../shared/multihost-skills/workbench-contract'

import { unpackWorkbenchValue } from '../../shared/multihost-skills/workbench-transfer'
import { workbenchTransfers } from './workbench-transfers'

async function runWorkbenchRpc(
  params: { workspaceId?: string; expectedWorkspacePath?: string; request: WorkbenchRequest },
  runtime: Pick<OrcaRuntimeService, 'showManagedWorktree' | 'resolveStructuredAgentAccountHome'>,
  access: 'read' | 'write'
) {
  if (isWorkbenchRead(params.request) !== (access === 'read')) {
    throw new Error('The requested Skills operation requires a different permission.')
  }
  if (params.request.action === 'publish' && !params.expectedWorkspacePath) {
    throw new Error('The reviewed project folder is required.')
  }
  let workspacePath: string | undefined
  if (params.workspaceId) {
    // The same workspace ID can exist on several hosts. Only this server's catalog may authorize its files.
    const worktree = await runtime.showManagedWorktree(`id:${params.workspaceId}`, 'local')
    if (worktree.id !== params.workspaceId || !isAbsolute(worktree.path)) {
      throw new Error('Workspace is unavailable on this Skills host.')
    }
    if (
      params.expectedWorkspacePath !== undefined &&
      params.expectedWorkspacePath !== worktree.path
    ) {
      throw new Error(
        'Project folder changed. Reopen the Skills workbench and review the destination.'
      )
    }
    workspacePath = worktree.path
  }
  const { runSkillWorkbench } = await import('./workbench-service')
  return runSkillWorkbench(params.request, {
    workspacePath,
    resolveCodexHome: async () => {
      const home = await runtime.resolveStructuredAgentAccountHome('codex', 'read')
      if (!('path' in home)) {
        throw new Error('Codex home unavailable')
      }
      return home.path
    },
    stateDirectory: join(getCanonicalUserDataPath(), 'skill-installs')
  })
}

async function handleWorkbench(
  params: WorkbenchWireParams,
  context: RpcContext,
  access: 'read' | 'write'
) {
  if ('request' in params && !params.paged) {
    return runWorkbenchRpc(params, context.runtime, access)
  }
  const transfers = workbenchTransfers(context, access)
  if ('request' in params) {
    // Reserve before a mutation; a full transfer registry must never hide its successful result.
    const id = access === 'write' ? transfers.reserve() : undefined
    try {
      return transfers.result(id, await runWorkbenchRpc(params, context.runtime, access))
    } catch (error) {
      if (id) {
        transfers.release(id)
      }
      throw error
    }
  }
  if (params.transfer === 'read') {
    return transfers.page(params.transferId, params.offset)
  }
  if (params.transfer === 'release') {
    transfers.release(params.transferId)
    return null
  }
  if (access !== 'write') {
    throw new Error('Writing a Skills transfer requires skills-admin permission.')
  }
  if (params.transfer === 'begin') {
    return {
      transferId: transfers.reserve({
        chunks: [],
        receivedLength: 0,
        expectedLength: params.length,
        workspaceId: params.workspaceId,
        expectedWorkspacePath: params.expectedWorkspacePath
      })
    }
  }
  if (params.transfer === 'append') {
    transfers.append(params.transferId, params.offset, params.chunk)
    return null
  }
  const upload = transfers.take(params.transferId)
  try {
    // Bound the manifest separately from file contents.
    const headerEnd = upload.packet.indexOf('\n')
    if (headerEnd === -1 || headerEnd > 5 * 1024 * 1024) {
      throw new Error('Invalid Skills upload manifest.')
    }
    const request = WorkbenchRequestSchema.parse(unpackWorkbenchValue(upload.packet))
    if (
      request.action !== 'apply' ||
      (request.scope === 'project') !== Boolean(upload.workspaceId)
    ) {
      throw new Error('Invalid staged Skills operation or workspace.')
    }
    const result = await runWorkbenchRpc(
      {
        request,
        workspaceId: upload.workspaceId,
        expectedWorkspacePath: upload.expectedWorkspacePath
      },
      context.runtime,
      access
    )
    return transfers.result(params.transferId, result)
  } catch (error) {
    transfers.release(params.transferId)
    throw error
  }
}

export function workbenchRpcMethods(paramsSchema: typeof WorkbenchRpcParams) {
  return [
    defineMethod({
      name: 'skills.workbenchRead',
      permission: 'workspace',
      share: 'not-shared',
      callers: { phone: 'refused', teammate: 'refused' },
      params: paramsSchema,
      handler: (params, context) => handleWorkbench(params, context, 'read')
    }),
    defineMethod({
      name: 'skills.workbenchWrite',
      permission: 'skills-admin',
      share: 'not-shared',
      callers: { phone: 'refused', teammate: 'refused' },
      params: paramsSchema,
      handler: (params, context) => handleWorkbench(params, context, 'write')
    })
  ] as const
}
