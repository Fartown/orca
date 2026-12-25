import { useContext, useMemo, useState } from 'react'
import type { ReactNodeViewProps } from '@tiptap/react'
import {
  HTML_BOX_LANGUAGE,
  markdownEmbedLanguage
} from '../../../../shared/markdown-embed-blocks/embed-language'
import { EmbedSurfaceContext, showsEmbeds } from '../embed-surface'
import { MarkdownEmbedBlock } from '../MarkdownEmbedBlock'
import { useOpenedEmbedSource } from './hidden-embed-source'

const PAGE_ONLY =
  'my-0! border-0! bg-transparent! [&>pre]:hidden! [&>select]:hidden! [&>.code-block-copy-btn]:hidden!'
/** A page can be thousands of lines long: they scroll here, so that it stays in reach. */
const SOURCE_TOO = '[&>pre]:max-h-96'

/** What a code block of the rich editor shows of its text: a drawing under it, a page instead of it. */
export function useRichEmbedFence({
  node,
  selectionInside = false
}: Pick<ReactNodeViewProps, 'node' | 'selectionInside'>): {
  className?: string
  shown: React.ReactNode
} {
  const surface = useContext(EmbedSurfaceContext)
  const [opened, setOpened] = useState(false)
  const isSourceShown = opened || selectionInside
  const pageSurface = useMemo(
    () => ({
      ...surface,
      source: { isShown: isSourceShown, toggle: () => setOpened(!isSourceShown) }
    }),
    [isSourceShown, surface]
  )
  const language = markdownEmbedLanguage(node.attrs.language)
  const source = node.textContent.trimEnd()
  const isPage = language === HTML_BOX_LANGUAGE
  useOpenedEmbedSource(node, isPage && isSourceShown)
  if (!language || !source.trim() || (isPage && !showsEmbeds(surface))) {
    return { shown: null }
  }
  const block = <MarkdownEmbedBlock language={language} source={source} />
  return {
    className: isPage ? (isSourceShown ? SOURCE_TOO : PAGE_ONLY) : undefined,
    shown: (
      <div
        contentEditable={false}
        className={isPage && !isSourceShown ? undefined : 'mermaid-preview'}
      >
        {isPage ? <EmbedSurfaceContext value={pageSurface}>{block}</EmbedSurfaceContext> : block}
      </div>
    )
  }
}
