import { createContext, type ReactNode } from 'react'
import type { EmbedFiles } from './embed-files'
import type { HtmlBoxHolder } from './html-box-run'

/** A document the reader has open, whether or not any of it is on screen. */
export type EmbedDocument = {
  /** Tells it from every other document that is open. */
  key: string
  isOpen: () => boolean
  /** Tells when that may have changed. */
  subscribe: (listener: () => void) => () => void
}

/** What a block has to know about the place it is shown in. */
export type EmbedSurface = {
  /**
   * The document the block is part of, where blocks come and go while it is open: its pages keep
   * running without them.
   */
  document: EmbedDocument | null
  files: EmbedFiles | null
  /** Draws Mermaid from a file the way the surface draws a Mermaid fence. */
  renderMermaid?: (source: string) => ReactNode
  /** Set where the reader's scrolling is followed, which cannot be seen over a page. */
  onGesture?: HtmlBoxHolder['onGesture']
  /** The top corners the window's own buttons are in, over a block that fills the window. */
  windowButtons?: { start: boolean; end: boolean }
}

export const EmbedSurfaceContext = createContext<EmbedSurface>({ document: null, files: null })
