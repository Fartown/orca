import {
  mentionHistoryResultSchema,
  mentionListResultSchema,
  mentionReceiptSchema
} from '../../../src/shared/workspace-session-mentions/contracts'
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
export const mentionHistory = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'workspaceMentions.history',
    method: 'workspaceMentions.history',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('workspace-mention-history', mentionHistoryResultSchema)
  })
)
export const submitMention = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'workspaceMentions.submit',
    method: 'workspaceMentions.submit',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('workspace-mention-receipt', mentionReceiptSchema)
  })
)
