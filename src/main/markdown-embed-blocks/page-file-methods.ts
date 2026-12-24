import { setTimeout as wait } from 'node:timers/promises'
import type { PageFileReply } from '../../shared/markdown-embed-blocks/page-file-reply'
import {
  MarkdownEmbedPageBodyParams,
  MarkdownEmbedPageFileParams,
  MarkdownEmbedPageModulesParams,
  MarkdownEmbedPageSendParams
} from '../../shared/rpc-contract/markdown-embed-params'
import type { LinkPreviewResource } from '../link-preview/link-preview-page-fetch'
import { defineMethod } from '../runtime/rpc/core'
import { fetchPageFile, sendPageRequest } from './page-file-fetch'
import { gatherPageModules } from './page-modules'
import { createPageFileReplies, type PageFileAnswer } from './page-file-replies'
import { createPageRequests } from './page-requests'

/** Shorter than a phone waits for one reply. */
const ANSWER_WAIT_MS = 20_000
const NOT_YET: PageFileReply = {
  status: 0,
  url: '',
  type: '',
  gzip: false,
  size: 0,
  bodyBase64: ''
}

const reply = createPageFileReplies()
const replyToRequest = createPageFileReplies()

const answerFrom = ({ status, contentType, body, url }: LinkPreviewResource): PageFileAnswer => ({
  status,
  url: url.href,
  type: contentType,
  body
})

const requests = createPageRequests(
  async (request: Parameters<typeof sendPageRequest>[0], body: Buffer) => {
    const answer = await sendPageRequest(request, body)
    return answer && answerFrom(answer)
  }
)
const requestKey = (clientId: string | undefined, id: string): string =>
  JSON.stringify([clientId, id])

/** The public web for the pages a phone runs, whose frame has no network of its own. */
export const PAGE_FILE_METHODS = [
  defineMethod({
    name: 'markdownEmbed.pageFile',
    permission: 'workspace',
    share: 'not-shared',
    params: MarkdownEmbedPageFileParams,
    handler: ({ offset = 0, url, headers = {} }, { signal, clientId }) =>
      reply(JSON.stringify([clientId, url, headers]), offset, async () => {
        const file = await fetchPageFile(url, headers, signal)
        if (!file) {
          throw new Error('page_file_unavailable')
        }
        return answerFrom(file)
      })
  }),
  defineMethod({
    name: 'markdownEmbed.pageBody',
    permission: 'workspace',
    share: 'not-shared',
    params: MarkdownEmbedPageBodyParams,
    handler: async ({ id, offset, bodyBase64 }, { clientId }) => {
      requests.addToBody(requestKey(clientId, id), offset, Buffer.from(bodyBase64, 'base64'))
      return {}
    }
  }),
  defineMethod({
    name: 'markdownEmbed.pageSend',
    permission: 'workspace',
    share: 'not-shared',
    params: MarkdownEmbedPageSendParams,
    handler: async ({ id, offset = 0, request }, { clientId }) => {
      const key = requestKey(clientId, id)
      const answer = requests.answer(key, request, Buffer.from(request?.bodyBase64 ?? '', 'base64'))
      const isThere = await Promise.race([
        answer.then(() => true),
        wait(ANSWER_WAIT_MS, false, { ref: false })
      ])
      return isThere
        ? replyToRequest(key, offset, async () => {
            const answered = await answer
            if (!answered) {
              throw new Error('page_file_unavailable')
            }
            return answered
          })
        : NOT_YET
    }
  }),
  defineMethod({
    name: 'markdownEmbed.pageModules',
    permission: 'workspace',
    share: 'not-shared',
    params: MarkdownEmbedPageModulesParams,
    handler: ({ offset = 0, headers = {}, ...page }, { signal, clientId }) =>
      reply(JSON.stringify([clientId, page]), offset, async () => {
        const gathered = await gatherPageModules(page, (url) => fetchPageFile(url, headers, signal))
        return {
          status: 200,
          url: '',
          type: 'application/json',
          body: Buffer.from(JSON.stringify(gathered))
        }
      })
  })
]
