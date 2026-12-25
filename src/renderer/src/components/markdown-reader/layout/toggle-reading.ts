import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import type { MarkdownViewMode } from '@/store/slices/editor/types/open-file'
import { normalizeMarkdownDefaultViewMode } from '../../../../../shared/editor/markdown/markdown-default-view-mode'

/** The view that each document was in before it was read. */
const before = new Map<string, MarkdownViewMode>()

/** Shows a document for reading in its own tab, or goes back to the view it was in before. */
export function toggleReading(fileId: string): void {
  const { markdownViewMode, settings } = useAppStore.getState()
  const mode =
    markdownViewMode[fileId] ?? normalizeMarkdownDefaultViewMode(settings?.markdownDefaultViewMode)
  if (mode !== 'preview') {
    before.set(fileId, mode)
  }
  appStoreActions.setEditorViewMode(fileId, 'edit')
  appStoreActions.setMarkdownViewMode(
    fileId,
    mode === 'preview' ? (before.get(fileId) ?? 'rich') : 'preview'
  )
}
