import { create } from 'zustand'
import { MARKDOWN_TOC_PANEL_DEFAULT_WIDTH } from '../../../../../shared/editor/markdown/markdown-toc-panel-width'

type ShareViewerStore = {
  markdownTocPanelWidth: number
  setMarkdownTocPanelWidth: (width: number) => void
  keybindings: Record<string, string[]>
  activeModal: 'none'
}

// Why: the share page bundles the app's TOC panel and image preview, which read only these fields.
export const useAppStore = create<ShareViewerStore>((set) => ({
  markdownTocPanelWidth: MARKDOWN_TOC_PANEL_DEFAULT_WIDTH,
  setMarkdownTocPanelWidth: (width) => set({ markdownTocPanelWidth: width }),
  keybindings: {},
  activeModal: 'none'
}))

export function useAppStoreKey<K extends keyof ShareViewerStore>(key: K): ShareViewerStore[K] {
  return useAppStore((state) => state[key])
}

// Why: the stand-in never replaces its actions, so one read stays current.
export const appStoreActions = useAppStore.getState()
