import { PAGE_FILE_PARTIAL } from '../../shared/markdown-embed-blocks/page-file-reply'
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

/** For a file, or for all the modules of a page: it does not start before it has them. */
const READ_TIMEOUT_MS = 25_000

const replyToRead = createPageFileReplies()

const answerFrom = (resource: LinkPreviewResource | null): PageFileAnswer | null =>
  resource && {
    status: resource.status,
    url: resource.url.href,
    type: resource.contentType,
    headers: resource.headers,
    body: resource.body
  }

const requests = createPageRequests(
  async (request: Parameters<typeof sendPageRequest>[0] & { bodySize: number }, body) =>
    answerFrom(await sendPageRequest(request, body))
)
const keyOf = (clientId: string | undefined, id: string): string => JSON.stringify([clientId, id])

/** The public web for the pages a phone runs, whose frame has no network of its own. */
export const PAGE_FILE_METHODS = [
  defineMethod({
    name: 'markdownEmbed.pageFile',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: MarkdownEmbedPageFileParams,
    handler: ({ id, offset = 0, file }, { clientId }) =>
      replyToRead(
        keyOf(clientId, id),
        offset,
        file &&
          (async () => answerFrom(await fetchPageFile(file, AbortSignal.timeout(READ_TIMEOUT_MS))))
      )
  }),
  defineMethod({
    name: 'markdownEmbed.pageBody',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: MarkdownEmbedPageBodyParams,
    handler: async ({ id, offset, bodyBase64 }, { clientId }) => {
      requests.addToBody(keyOf(clientId, id), offset, Buffer.from(bodyBase64, 'base64'))
      return {}
    }
  }),
  defineMethod({
    name: 'markdownEmbed.pageSend',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: MarkdownEmbedPageSendParams,
    handler: ({ id, offset = 0, request }, { clientId }) =>
      requests.answer(keyOf(clientId, id), offset, request)
  }),
  defineMethod({
    name: 'markdownEmbed.pageModules',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: MarkdownEmbedPageModulesParams,
    handler: ({ id, offset = 0, page }, { clientId }) =>
      replyToRead(
        keyOf(clientId, id),
        offset,
        page &&
          (async () => {
            const { isWhole, ...gathered } = await gatherPageModules(
              page,
              (url, signal) => fetchPageFile({ url, headers: page.headers }, signal),
              AbortSignal.timeout(READ_TIMEOUT_MS)
            )
            return {
              status: isWhole ? 200 : PAGE_FILE_PARTIAL,
              url: '',
              type: 'application/json',
              headers: {},
              body: Buffer.from(JSON.stringify(gathered))
            }
          })
      )
  })
]
