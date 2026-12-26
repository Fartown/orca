import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { readRuntimeDirectory } from '@/runtime/files/reads/runtime-directory-read'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { joinPath } from '@/lib/path'
import { relativePathInsideRoot } from '../../../../../shared/file-access/cross-platform-path'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import { MARKDOWN_DOCUMENT_LISTING_ERROR_MESSAGE } from '../../../../../shared/file-listing/markdown-document-listing-limits'
import { parentFolder } from './document-group'

const MARKDOWN_NAME = /^(.+)\.(?:md|mdx|markdown)$/i
const folderOnly = new WeakSet<readonly MarkdownDocument[]>()

/** Whether the workspace has too many documents, and these are the ones beside the one that is read. */
export function isFolderOnly(documents: readonly MarkdownDocument[]): boolean {
  return folderOnly.has(documents)
}

/** Lists the workspace, or the folder of `filePath` in one that is too large to be listed. */
export async function listOrReadFolder(
  context: RuntimeFileOperationArgs & { worktreePath: string },
  filePath: string,
  list: (context: RuntimeFileOperationArgs) => Promise<MarkdownDocument[]>
): Promise<MarkdownDocument[]> {
  try {
    return await list(context)
  } catch (error) {
    if (readIpcErrorDetail(error) !== MARKDOWN_DOCUMENT_LISTING_ERROR_MESSAGE) {
      throw error
    }
    const { worktreePath } = context
    const relativePath = relativePathInsideRoot(worktreePath, filePath)
    if (relativePath === null) {
      return []
    }
    const folder = parentFolder(relativePath)
    const folderPath = folder ? joinPath(worktreePath, folder) : worktreePath
    const entries = await readRuntimeDirectory(context, folderPath).catch(() => [])
    const documents = entries.flatMap(({ name: basename, isDirectory }) => {
      const name = isDirectory ? undefined : MARKDOWN_NAME.exec(basename)?.[1]
      return name === undefined
        ? []
        : [
            {
              filePath: joinPath(folderPath, basename),
              relativePath: folder ? `${folder}/${basename}` : basename,
              basename,
              name
            }
          ]
    })
    folderOnly.add(documents)
    return documents
  }
}
