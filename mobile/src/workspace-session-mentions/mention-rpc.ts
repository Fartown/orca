import { mentionListResultSchema } from '../../../src/shared/workspace-session-mentions/contracts'
import { bindDeferredRpcOperation, defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

export const listMentions = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'workspaceMentions.list',
    method: 'workspaceMentions.list',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('workspace-mention-candidates', mentionListResultSchema)
  })
)
