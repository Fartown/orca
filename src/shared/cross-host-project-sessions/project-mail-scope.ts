import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { ProjectMailBindingSchema } from './project-mail-binding'

export const PROJECT_MAIL_SCOPE_PAGE_SIZE = 8

export const ProjectMailScopeChecks = lazyZodSchema(() =>
  z.array(ProjectMailBindingSchema).max(PROJECT_MAIL_SCOPE_PAGE_SIZE)
)

export const ProjectMailScopeVerdicts = lazyZodSchema(() =>
  z
    .array(
      z.strictObject({
        binding: ProjectMailBindingSchema,
        reason: z.enum(['project_out_of_scope', 'recipient_gone', 'managed_worker'])
      })
    )
    .max(PROJECT_MAIL_SCOPE_PAGE_SIZE)
)

export type ProjectMailScopeVerdict = z.infer<typeof ProjectMailScopeVerdicts>[number]
