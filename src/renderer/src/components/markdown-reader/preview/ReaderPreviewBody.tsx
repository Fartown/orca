import { useMemo } from 'react'
import type { Components } from 'react-markdown'
import { useTranslate } from '@/i18n/use-translate'
import { MarkdownPreviewBody } from '../../editor/markdown-preview/render-tree/MarkdownPreviewBody'
import { markdownTree } from '../changes/compare-markdown'
import { ComparedText } from '../changes/ComparedText'
import { useIsInReader, useReaderSnapshot } from '../reader-session'

type Text = { content: string; components: Components }

/** The text of a preview, in a reader also with what changed in it. */
export function ReaderPreviewBody(text: Text): React.JSX.Element {
  return useIsInReader() ? <ReaderText {...text} /> : <MarkdownPreviewBody {...text} />
}

/** Always drawn the same way, so that showing what changed keeps the blocks that did not. */
function ReaderText({ content, components }: Text): React.JSX.Element | null {
  const footnoteLabel = useTranslate()('markdownReader.footnotes', 'Footnotes')
  const changed = useReaderSnapshot(({ compared, shownChange }) =>
    shownChange === null ? compared?.marked : compared?.tree
  )
  const hasChanged = changed !== undefined
  const plain = useMemo(
    () => (hasChanged ? null : markdownTree(content, footnoteLabel)),
    [hasChanged, content, footnoteLabel]
  )
  const tree = changed ?? plain
  return tree ? <ComparedText tree={tree} components={components} /> : null
}
