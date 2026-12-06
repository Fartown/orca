import { expect, it } from 'vitest'
import { loadMarkdownPreviewImage } from '../files/markdown/mobile-markdown-image-source'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'

const PNG = 'iVBORw0KGgo='

/** A host that holds one image, at `/reports/run/shots/a.png`. */
const host: MobileFilePreviewRpcSender = {
  sendRequest: async (method, params) =>
    method === 'files.readChatImage' &&
    JSON.stringify(params) === '{"worktree":"id:wt","path":"/reports/run/shots/a.png"}'
      ? {
          id: '1',
          ok: true,
          result: { content: PNG, isBinary: true, isImage: true, mimeType: 'image/png' },
          _meta: { runtimeId: 'host' }
        }
      : {
          id: '1',
          ok: false,
          error: { code: 'runtime_error', message: 'missing' },
          _meta: { runtimeId: 'host' }
        }
}

it.each([
  ['beside a file outside the workspace', '/reports/run/report.md', 'shots/a.png'],
  ['by absolute path from a workspace file', 'docs/report.md', '/reports/run/shots/a.png']
])('draws an image named %s', async (_name, documentPath, href) => {
  await expect(loadMarkdownPreviewImage(host, 'wt', documentPath, href)).resolves.toBe(
    `data:image/png;base64,${PNG}`
  )
})
