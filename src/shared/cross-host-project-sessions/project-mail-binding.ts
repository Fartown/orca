import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  isProjectMailTerminalAddress,
  ProjectMailAddressSchema,
  ProjectMailAgentSessionIdSchema
} from './project-mail-address'

export const PROJECT_CLIENT_FIRST_MAIL_KIND = 'project_client_ask'

const endpoint = lazyZodSchema(() =>
  z
    .strictObject({
      memberRef: z.string().min(1).max(2048),
      address: ProjectMailAddressSchema,
      orcaSessionId: ProjectMailAgentSessionIdSchema.optional()
    })
    .refine(
      ({ address, orcaSessionId }) =>
        orcaSessionId === undefined || isProjectMailTerminalAddress(address)
    )
)

export const ProjectMailBindingSchema = lazyZodSchema(() =>
  z.strictObject({
    collabScope: z.literal('project_session'),
    grantRevision: z.int().positive(),
    rootMessageId: z.string().regex(/^msg_[0-9a-f]{12}$/),
    dbox: endpoint,
    mini: endpoint
  })
)

export type ProjectMailBinding = z.infer<typeof ProjectMailBindingSchema>

export function projectMailConversationId(rootMessageId: ProjectMailBinding['rootMessageId']) {
  return `projectconv_${rootMessageId.slice('msg_'.length)}`
}
