import type { AcpDialect } from '../../acp/acp-dialects/acp-dialect'
import { ACP_EXTENSION_SESSION_STEERING } from '../../acp/acp-dialects/acp-steering-dialect'

// TRAE's own sign-in failures name its login command; MCP servers' auth errors never do.
const SIGNED_OUT_MESSAGE =
  /traecli login|TRAE (enterprise )?authentication (required|failed)|Trae account session is no longer valid/i

export const TRAE_ACP_DIALECT: AcpDialect = {
  // 0.221.0 advertises the same `_meta.steering.supported` and `_session/steering` as OMP.
  sessionSteering: ACP_EXTENSION_SESSION_STEERING,
  // TRAE serves its request_user_input tool as a form only to clients that answer forms.
  clientCapabilities: { elicitation: { form: {} } },
  authenticationRequired: (error) => SIGNED_OUT_MESSAGE.test(error.message)
}
