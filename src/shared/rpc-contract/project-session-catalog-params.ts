import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const ProjectSessionCatalogParams = lazyZodSchema(() =>
  z.object({ installationId: z.string().min(1).max(256), instanceId: z.string().min(1).max(256) })
)
