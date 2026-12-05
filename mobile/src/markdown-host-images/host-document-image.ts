import { resolveRuntimePath } from '../../../src/shared/file-access/cross-platform-path'
import { buildImageDataUri } from '../../../src/shared/file-preview/image-data-uri'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import { translate } from '../i18n/mobile-i18n'
import {
  hostImageRead,
  withImageReadSlot
} from '../session/native-chat/visual/mobile-native-chat-image-preview'

/** An image a Markdown file names outside its workspace, read by the workspace's host under the chat-image rule. */
export async function loadHostDocumentImage(
  client: MobileFilePreviewRpcSender | null,
  worktreeId: string,
  documentPath: string,
  imagePath: string,
  signal: AbortSignal = new AbortController().signal
): Promise<string> {
  if (!client) {
    throw new Error(translate('common.waitingForHost', 'Waiting for host…'))
  }
  const path = resolveRuntimePath(resolveRuntimePath(documentPath, '..'), imagePath)
  const image = await withImageReadSlot(signal, async () =>
    hostImageRead.interpret(
      await hostImageRead.request(
        client,
        { worktree: `id:${worktreeId}`, path },
        { timeoutMs: 15_000, budgetSpansConnect: true }
      )
    )
  )
  const uri = image?.isImage && image.content && buildImageDataUri(image.mimeType, image.content)
  if (!uri) {
    throw new Error(translate('files.markdownPreviewImage.loadFailed', 'Unable to load image'))
  }
  return uri
}
