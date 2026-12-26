import type React from 'react'
import type { Editor } from '@tiptap/react'
import { readerFontSize } from '../../../markdown-reader/layout/reading-layout'
import { useReaderPreferences } from '../../../markdown-reader/layout/reader-preferences'
import { useRichMarkdownWidthToggle } from '../viewport/use-rich-markdown-width-toggle'

/** Owns the review rail's lagged width state, so applying it re-renders only this shell. */
export function RichMarkdownEditorShell({
  editor,
  editorFontZoomLevel,
  rootRef,
  onFocusLeave,
  scrollContainerRef,
  reviewRailExpanded,
  annotationPopoverFrom,
  children
}: {
  editor: Editor | null
  editorFontZoomLevel: number
  rootRef: (node: HTMLDivElement | null) => void
  onFocusLeave: (event: React.FocusEvent<HTMLDivElement>) => void
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  reviewRailExpanded: boolean
  annotationPopoverFrom: number | undefined
  children: React.ReactNode
}): React.JSX.Element {
  // Why: a new draft holds its selection instead, beside the popover that keeps its opening top.
  const railExpanded = useRichMarkdownWidthToggle(
    reviewRailExpanded,
    editor,
    scrollContainerRef,
    annotationPopoverFrom
  )
  const { textSize } = useReaderPreferences()
  const style: React.CSSProperties & Record<`--${string}`, number | string> = {
    '--editor-font-zoom-level': editorFontZoomLevel,
    '--rich-md-font-size': `${readerFontSize(textSize, editorFontZoomLevel)}px`
  }
  return (
    <div
      ref={rootRef}
      onBlur={onFocusLeave}
      className={`rich-markdown-editor-shell ${
        railExpanded ? 'has-rich-markdown-review-notes' : ''
      }`.trim()}
      style={style}
    >
      {children}
    </div>
  )
}
