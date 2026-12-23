import { create } from 'zustand'
import { MARKDOWN_TOC_PANEL_DEFAULT_WIDTH } from '../../../../../shared/editor/markdown/markdown-toc-panel-width'
type ShareViewerModal = 'none' | 'diagram-viewer'

type ShareViewerStore = {
  markdownTocPanelWidth: number
  setMarkdownTocPanelWidth: (width: number) => void
  activeModal: ShareViewerModal
  modalData: Record<string, unknown>
  openModal: (modal: ShareViewerModal, data?: Record<string, unknown>) => void
  closeModal: () => void
  keybindings: Record<string, string[]>
}

// Why: the share page bundles the app's TOC panel, diagram viewer and image preview, which read only these fields.
export const useAppStore = create<ShareViewerStore>((set) => ({
  markdownTocPanelWidth: MARKDOWN_TOC_PANEL_DEFAULT_WIDTH,
  setMarkdownTocPanelWidth: (width) => set({ markdownTocPanelWidth: width }),
  activeModal: 'none',
  modalData: {},
  openModal: (modal, data = {}) => set({ activeModal: modal, modalData: data }),
  closeModal: () => set({ activeModal: 'none', modalData: {} }),
  keybindings: {}
}))

export function useAppStoreKey<K extends keyof ShareViewerStore>(key: K): ShareViewerStore[K] {
  return useAppStore((state) => state[key])
}

// Why: the stand-in never replaces its actions, so one read stays current.
export const appStoreActions = useAppStore.getState()
