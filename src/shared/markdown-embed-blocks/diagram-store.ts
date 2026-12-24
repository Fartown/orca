import type { MarkdownDiagramEmbedImage } from './svg-embed-source'

/** `line` is the line of the fence the drawing stopped at, from 1, when there is one. */
export type DrawnDiagram = MarkdownDiagramEmbedImage | { error: string; line: number | null }

/** What a fence's source draws as in each colour scheme, for blocks to show and to ask for. */
export type DiagramStore = {
  subscribe: (listener: () => void) => () => void
  /** Null until drawn, then the same object for as long as the result stands. */
  read: (source: string, dark: boolean) => DrawnDiagram | null
  /** Starts drawing unless it is drawn or under way; a block calls it when it mounts. */
  draw: (source: string, dark: boolean) => void
}
