import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { WorkbenchRequestSchema, type WorkbenchRequest } from './workbench-contract'
import { WORKBENCH_CHUNK_CHARS, WORKBENCH_TRANSFER_CHARS } from './workbench-transfer'

export function isWorkbenchRead(request: WorkbenchRequest): boolean {
  return request.action === 'list' || request.action === 'read' || request.action === 'history'
}

export const WorkbenchRpcParams = lazyZodSchema(() => {
  const workspaceId = z.string().min(1).max(8192).optional()
  const expectedWorkspacePath = z.string().min(1).max(32768).optional()
  const transferId = z.uuid()
  const offset = z.int().nonnegative().max(WORKBENCH_TRANSFER_CHARS)
  return z.union([
    z
      .strictObject({
        workspaceId,
        expectedWorkspacePath,
        request: WorkbenchRequestSchema,
        paged: z.literal(true).optional()
      })
      .refine((p) => (p.request.scope === 'project') === Boolean(p.workspaceId), {
        message: 'Project Skills require a workspace ID on this host.'
      }),
    z.strictObject({
      transfer: z.literal('begin'),
      workspaceId,
      expectedWorkspacePath,
      length: z.int().positive().max(WORKBENCH_TRANSFER_CHARS)
    }),
    z.strictObject({
      transfer: z.literal('append'),
      transferId,
      offset,
      chunk: z.string().min(1).max(WORKBENCH_CHUNK_CHARS)
    }),
    z.strictObject({ transfer: z.literal('apply'), transferId }),
    z.strictObject({ transfer: z.literal('read'), transferId, offset }),
    z.strictObject({ transfer: z.literal('release'), transferId })
  ])
})
export type WorkbenchWireParams = z.infer<typeof WorkbenchRpcParams>
