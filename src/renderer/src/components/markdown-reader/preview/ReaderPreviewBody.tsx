import type { Components } from 'react-markdown'
import { MarkdownPreviewBody } from '../../editor/markdown-preview/render-tree/MarkdownPreviewBody'
import { ComparedText } from '../changes/ComparedText'
import { useReaderSnapshot } from '../reader-session'

/** The text of a preview, in a reader also with what changed in it. */
export function ReaderPreviewBody({
  content,
  components
}: {
  content: string
  components: Components
}): React.JSX.Element {
  const tree = useReaderSnapshot(({ compared, shownChange }) =>
    shownChange === null ? null : (compared?.tree ?? null)
  )
  return tree ? (
    <ComparedText tree={tree} components={components} />
  ) : (
    <MarkdownPreviewBody content={content} components={components} />
  )
}
