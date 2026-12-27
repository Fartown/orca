import { useMemo } from 'react'
import { findRichMarkdownSearchMatches } from '@/components/editor/rich-markdown/search/rich-markdown-search'
import { createRichMarkdownSearchMatchesCache } from '@/components/editor/rich-markdown/search/rich-markdown-search-matches-cache'
import { recomputeOn } from '@/lib/recompute-on'
import { useOpenedEmbedSources } from './hidden-embed-source'

/** What a search in the rich editor finds matches with: another one when a page's source opens or closes. */
export function useFindMatches(searching: boolean): typeof findRichMarkdownSearchMatches {
  const openedSources = useOpenedEmbedSources(searching)
  return useMemo(
    () =>
      searching
        ? recomputeOn([openedSources], createRichMarkdownSearchMatchesCache)
        : findRichMarkdownSearchMatches,
    [openedSources, searching]
  )
}
