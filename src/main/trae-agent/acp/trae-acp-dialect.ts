import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { AcpDialect } from '../../acp/acp-dialects/acp-dialect'

const steeringSupportSchema = lazyZodSchema(() =>
  z.looseObject({ steering: z.looseObject({ supported: z.literal(true) }) })
)

// TRAE's own sign-in failures name its login command; MCP servers' auth errors never do.
const SIGNED_OUT_MESSAGE =
  /traecli login|TRAE (enterprise )?authentication (required|failed)|Trae account session is no longer valid/i

export const TRAE_ACP_DIALECT: AcpDialect = {
  // 0.221.0 initialize advertises `_meta.steering.supported`, so a send joins the running turn.
  sessionSteering: ({ _meta }) => steeringSupportSchema.safeParse(_meta).success,
  // TRAE serves its request_user_input tool as a form only to clients that answer forms.
  clientCapabilities: { elicitation: { form: {} } },
  authenticationRequired: (error) => SIGNED_OUT_MESSAGE.test(error.message)
}
