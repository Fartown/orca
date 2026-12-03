import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { WorkbenchRequestSchema, type WorkbenchRequest } from './workbench-contract'

export function isWorkbenchRead(request: WorkbenchRequest): boolean {
  return request.action === 'list' || request.action === 'read' || request.action === 'history'
}

export const WorkbenchRpcParams = lazyZodSchema(() =>
  z
    .strictObject({
      workspaceId: z.string().min(1).max(8192).optional(),
      request: WorkbenchRequestSchema
    })
    .refine(({ workspaceId, request }) => (request.scope === 'project') === Boolean(workspaceId), {
      message: 'Project Skills require a workspace ID on this host.'
    })
)
