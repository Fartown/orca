import { memo, useMemo, useSyncExternalStore } from 'react'
import 'katex/dist/katex.min.css'
import '@/assets/markdown-preview.css'
import { useTranslate } from '@/i18n/use-translate'
import type { Components } from 'react-markdown'
import { KeptMarkdown } from '@/markdown-embed-blocks/KeptMarkdown'
import { MARKDOWN_REMARK_PLUGINS, MARKDOWN_REHYPE_PLUGINS } from './markdown-preview-plugins'
import { markdownPreviewUrlTransform } from '../links/markdown-preview-url-transform'
import {
  isPierreHighlightsReady,
  subscribePierreHighlightsReady
} from '@/lib/syntax-highlighting/pierre-highlights-loader'

// Why: React Compiler memoizes <Markdown> on props; swapping plugin ref invalidates it on ready.
const READY_MARKDOWN_REHYPE_PLUGINS = [...MARKDOWN_REHYPE_PLUGINS]
const NOOP_SUBSCRIBE = (): (() => void) => () => {}
const ALWAYS_READY = (): boolean => true
// Conservative pre-scan: matches fenced blocks with an info string or raw HTML <pre>.
const MAY_HAVE_HIGHLIGHTABLE_CODE = /(?:`{3}|~{3})[ \t]*[^\s`~]|<pre\b/i

// Why: find-state renders must not rebuild the full remark/rehype pipeline.
export const MarkdownPreviewBody = memo(function MarkdownPreviewBody({
  content,
  components
}: {
  content: string
  components: Components
}) {
  const waitForHighlights = !isPierreHighlightsReady() && MAY_HAVE_HIGHLIGHTABLE_CODE.test(content)
  const highlightsReady = useSyncExternalStore(
    waitForHighlights ? subscribePierreHighlightsReady : NOOP_SUBSCRIBE,
    waitForHighlights ? isPierreHighlightsReady : ALWAYS_READY,
    waitForHighlights ? isPierreHighlightsReady : ALWAYS_READY
  )
  const footnoteLabel = useTranslate()('markdownReader.footnotes', 'Footnotes')
  const rehypeOptions = useMemo(
    () => ({ footnoteLabel, footnoteLabelProperties: {} }),
    [footnoteLabel]
  )
  return (
    <KeptMarkdown
      components={components}
      urlTransform={markdownPreviewUrlTransform}
      remarkPlugins={MARKDOWN_REMARK_PLUGINS}
      remarkRehypeOptions={rehypeOptions}
      rehypePlugins={highlightsReady ? READY_MARKDOWN_REHYPE_PLUGINS : MARKDOWN_REHYPE_PLUGINS}
    >
      {content}
    </KeptMarkdown>
  )
})
