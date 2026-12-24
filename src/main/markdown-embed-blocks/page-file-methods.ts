import {
  MarkdownEmbedPageFileParams,
  MarkdownEmbedPageModulesParams
} from '../../shared/rpc-contract/markdown-embed-params'
import { defineMethod } from '../runtime/rpc/core'
import { fetchPageFile } from './page-file-fetch'
import { gatherPageModules } from './page-modules'
import { createPageFileReplies } from './page-file-replies'

const reply = createPageFileReplies()

/** Files on the public web for the pages a phone runs, whose frame has no network of its own. */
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
        const { status, contentType, body } = file
        return { status, url: file.url.href, type: contentType, body }
      })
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
