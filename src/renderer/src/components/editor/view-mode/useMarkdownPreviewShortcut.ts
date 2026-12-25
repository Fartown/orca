import { useEffect, type RefObject } from 'react'
import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { canOpenMarkdownPreview, isMarkdownPreviewShortcut } from './markdown-preview-controls'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'

type UseMarkdownPreviewShortcutParams = {
  activeFile: OpenFile | null
  panelRef: RefObject<HTMLDivElement | null>
  /** Goes to reading, or back to the view the document was in before. */
  onToggle: (fileId: string) => void
}

export function useMarkdownPreviewShortcut({
  activeFile,
  panelRef,
  onToggle
}: UseMarkdownPreviewShortcutParams): void {
  const keybindings = useAppStoreKey('keybindings')
  const activeFilePath = activeFile?.filePath ?? null
  const activeFileRelativePath = activeFile?.relativePath ?? null
  const activeFileId = activeFile?.id ?? null
  const activeFileMode = activeFile?.mode ?? null
  const activeFileDiffSource = activeFile?.diffSource

  useEffect(() => {
    if (!activeFilePath || !activeFileRelativePath || !activeFileId || !activeFileMode) {
      return
    }
    const shortcutLanguage =
      activeFileMode === 'diff'
        ? detectLanguage(activeFileRelativePath)
        : detectLanguage(activeFilePath)
    const canShowMarkdownPreview = canOpenMarkdownPreview({
      language: shortcutLanguage,
      mode: activeFileMode,
      diffSource: activeFileDiffSource
    })
    if (!canShowMarkdownPreview) {
      return
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        !isMarkdownPreviewShortcut(event, getShortcutPlatform(), keybindings)
      ) {
        return
      }
      const root = panelRef.current
      const target = event.target
      if (!root || !(target instanceof Node) || !root.contains(target)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      onToggle(activeFileId)
    }
    addAppKeyListener('keydown', handleKeyDown)
    return () => removeAppKeyListener('keydown', handleKeyDown)
  }, [
    activeFileDiffSource,
    activeFileMode,
    activeFilePath,
    activeFileId,
    activeFileRelativePath,
    keybindings,
    onToggle,
    panelRef
  ])
}
