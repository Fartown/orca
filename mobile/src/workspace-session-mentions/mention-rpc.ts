import {
  SESSION_CANDIDATES_METHOD,
  sessionCandidateListSchema
} from '../../../src/shared/workspace-session-mentions/session-candidates'
import { bindDeferredRpcOperation, defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

export const listSessionCandidates = bindDeferredRpcOperation(
  defineRpcOperation({
    name: SESSION_CANDIDATES_METHOD,
    method: SESSION_CANDIDATES_METHOD,
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('workspace-session-candidates', sessionCandidateListSchema)
  })
)
