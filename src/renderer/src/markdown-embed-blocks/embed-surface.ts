import { createContext, type ReactNode } from 'react'
import type { EmbedFiles } from './embed-files'
import type { HtmlBoxHolder } from './html-box-run'

/** What a block has to know about the place it is shown in. */
export type EmbedSurface = {
  /**
   * The document the block is part of, by a name of its own while it is open. Its pages keep
   * running even when the blocks that show them come and go.
   */
  document: string | null
  files: EmbedFiles | null
  /** Draws Mermaid from a file the way the surface draws a Mermaid fence. */
  renderMermaid?: (source: string) => ReactNode
  /** Set where the reader's scrolling is followed, which cannot be seen over a page. */
  onGesture?: HtmlBoxHolder['onGesture']
}

export const EmbedSurfaceContext = createContext<EmbedSurface>({ document: null, files: null })
