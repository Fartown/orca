import * as z from 'zod'
import { parseExecutionHostId } from '../execution-host/execution-host'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const ProjectSessionCatalogParams = lazyZodSchema(() =>
  z.object({ installationId: z.string().min(1).max(256), instanceId: z.string().min(1).max(256) })
)

export const ProjectSessionClientListParams = lazyZodSchema(() =>
  z.union([
    z.strictObject({
      repoId: z.string().min(1).max(2048),
      executionHostId: z.string().refine((id) => {
        const host = parseExecutionHostId(id)
        return host !== null && host.kind !== 'runtime'
      })
    }),
    z.strictObject({ worktreeId: z.string().min(1).max(8192) })
  ])
)
