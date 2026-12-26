import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { acquireEditorFileOperation } from '@/lib/editor/file-operations/editor-file-operation-owner'
import {
  isMissingRuntimePathError,
  statRuntimePath
} from '@/runtime/files/metadata/runtime-file-metadata-client'
import { sideGroupPlacement } from '@/lib/browser/documents/side-group-placement'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import { selectMarkdownDocumentWorktreePath } from '../../editor/markdown/documents/markdown-document-worktree-path-selector'

/** `here` is the tab that the next one takes the place of, as in the file tree. */
export type OpenPlace = 'here' | 'tab' | 'side'

function groupFor(place: OpenPlace, worktreeId: string): string | undefined {
  const state = useAppStore.getState()
  const current = state.activeGroupIdByWorktree?.[worktreeId]
  const side = place === 'side' && sideGroupPlacement(state, worktreeId, current ?? null)
  return side
    ? (side.existingSibling ??
        state.createEmptySplitGroup(worktreeId, side.sourceGroupId, 'right') ??
        current)
    : current
}

/** Opens a document of the workspace that `from` is in, in the view that `from` is read in. */
export async function openReaderDocument(
  from: OpenFile,
  document: MarkdownDocument,
  view: 'preview' | 'rich',
  place: OpenPlace,
  anchor?: string | null
): Promise<void> {
  const { worktreeId } = from
  const { filePath, relativePath } = document
  const worktreePath = selectMarkdownDocumentWorktreePath(useAppStore.getState(), worktreeId)
  if (!worktreePath) {
    return
  }
  let provenance: OpenFile['operationProvenance']
  try {
    const operation = acquireEditorFileOperation(useAppStore.getState, from, {
      filePath,
      worktreePath
    })
    provenance = operation.provenance
    await statRuntimePath(operation.context, filePath)
  } catch (error) {
    if (isMissingRuntimePathError(error)) {
      toast.error(
        translate('markdownReader.documentGone', '{{name}} is no longer there', {
          name: document.basename
        })
      )
      return
    }
    // The tab says what is wrong with the host.
  }
  const opened = appStoreActions.openFile(
    {
      filePath,
      relativePath,
      worktreeId,
      language: 'markdown',
      mode: 'edit',
      ...(provenance
        ? {
            operationProvenance: provenance,
            runtimeEnvironmentId: provenance.generation.route.runtimeEnvironmentId
          }
        : { runtimeEnvironmentId: from.runtimeEnvironmentId })
    },
    {
      preview: place === 'here',
      recordReplacedPreview: place === 'here',
      targetGroupId: groupFor(place, worktreeId)
    }
  )
  const fileId = await opened
  if (!fileId) {
    return
  }
  appStoreActions.setMarkdownViewMode(fileId, view)
  if (anchor) {
    appStoreActions.setPendingMarkdownAnchor({ fileId, anchor })
  }
}
