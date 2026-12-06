import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const ProjectSessionGrantParams = lazyZodSchema(() =>
  z.object({ environmentId: z.string().trim().min(1).max(500) })
)

export const ProjectSessionGrantUpdateParams = lazyZodSchema(() =>
  ProjectSessionGrantParams.extend({ expectedPairingRevision: z.int().nonnegative() })
)

export type ProjectSessionGrantListRow = {
  environmentId: string
  name: string
  enabled: boolean
  revision: number
  pendingRevokeRevision: number | null
}
