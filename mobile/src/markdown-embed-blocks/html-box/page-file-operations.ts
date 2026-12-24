import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

// Checked against src/shared/markdown-embed-blocks/page-file-reply.ts, as the computer answers.
const replySchema = z.looseObject({
  status: z.number(),
  url: z.string(),
  type: z.string(),
  headers: z.record(z.string(), z.string()),
  gzip: z.boolean(),
  size: z.number(),
  bodyBase64: z.string()
})

export const pageFileRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'markdown-embed.page-file',
    method: 'markdownEmbed.pageFile',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('markdown-embed-page-file', replySchema)
  })
)

export const pageModulesRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'markdown-embed.page-modules',
    method: 'markdownEmbed.pageModules',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('markdown-embed-page-modules', replySchema)
  })
)

export const pageRequestSend = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'markdown-embed.page-send',
    method: 'markdownEmbed.pageSend',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('markdown-embed-page-send', replySchema)
  })
)

/** The beginning of a request's body that one message has no room for. */
export const pageBodySend = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'markdown-embed.page-body',
    method: 'markdownEmbed.pageBody',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('markdown-embed-page-body', z.looseObject({}))
  })
)

/** What `pageModulesRead` brings, as JSON in the body. */
export const pageModulesSchema = z.object({
  sources: z.array(z.string()),
  modules: z.array(z.object({ url: z.string(), code: z.string() }))
})
