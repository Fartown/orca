import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const groupingIdSchema = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .refine((id) => !id.includes('\0'))
)

export const projectGroupingMemberSchema = lazyZodSchema(() =>
  z.strictObject({
    rawHostId: groupingIdSchema,
    rawRepoId: groupingIdSchema,
    rawProjectId: groupingIdSchema,
    authoritativeProjectId: groupingIdSchema.nullable(),
    inheritanceProjectId: groupingIdSchema.nullable(),
    repoDisplayName: z.string(),
    projectDisplayName: z.string(),
    projectGroupId: z.string().nullable().optional(),
    protectedCheckout: z.boolean()
  })
)

export const projectGroupingCatalogSchema = lazyZodSchema(() =>
  z.strictObject({
    members: z.array(projectGroupingMemberSchema),
    folderGroupNames: z.array(z.strictObject({ id: groupingIdSchema, name: z.string() }))
  })
)

export type ProjectGroupingMember = z.infer<typeof projectGroupingMemberSchema>
export type ProjectGroupingCatalog = z.infer<typeof projectGroupingCatalogSchema>
