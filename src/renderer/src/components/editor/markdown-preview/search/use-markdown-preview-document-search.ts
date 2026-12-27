import { useEffect, useEffectEvent, useState } from 'react'
import type { MarkdownPreviewFoundation } from '../surface/use-markdown-preview-foundation'
import type { MarkdownPreviewDocumentMatch } from '../document-worker/markdown-preview-document-types'
import type { MarkdownPreviewDocumentClient } from '../document-worker/markdown-preview-document-client'

type SearchResult = {
  client: MarkdownPreviewDocumentClient
  query: string
  matches: MarkdownPreviewDocumentMatch[]
  truncated: boolean
  failed: boolean
}

/** From here on a match is not under the find bar. */
const BELOW_BAR = 80

export function useMarkdownPreviewDocumentSearch(
  client: MarkdownPreviewDocumentClient | null,
  foundation: Pick<
    MarkdownPreviewFoundation,
    | 'query'
    | 'isSearchOpen'
    | 'setMatchCount'
    | 'setActiveMatchIndex'
    | 'activeMatchIndex'
    | 'rootRef'
    | 'bodyRef'
  >,
  enabled: boolean
) {
  const { query, isSearchOpen, setMatchCount, setActiveMatchIndex } = foundation
  const [result, setResult] = useState<SearchResult | null>(null)
  /** Goes on from the match it was at; else from what is on the screen. */
  const blockToStartAt = useEffectEvent((): number => {
    const before = result?.client === client ? result.matches[foundation.activeMatchIndex] : null
    if (before) {
      return before.block
    }
    const top = foundation.rootRef.current?.getBoundingClientRect().top ?? 0
    const blocks =
      foundation.bodyRef.current?.querySelectorAll<HTMLElement>('[data-preview-block-index]') ?? []
    const shown = Array.from(blocks).find(
      (block) => block.getBoundingClientRect().bottom > top + BELOW_BAR
    )
    return Number(shown?.dataset.previewBlockIndex ?? 0)
  })
  useEffect(() => {
    if (!enabled || !client) {
      return
    }
    let current = true
    const from = blockToStartAt()
    setMatchCount(0)
    setActiveMatchIndex(-1)
    void client
      .request({ type: 'search', query: isSearchOpen ? query : '' })
      .then((response) => {
        if (!current || response.type !== 'search') {
          return
        }
        setResult({
          client,
          query,
          matches: response.matches,
          truncated: response.truncated,
          failed: false
        })
        setMatchCount(response.matches.length)
        const next = response.matches.findIndex(({ block }) => block >= from)
        setActiveMatchIndex(response.matches.length > 0 ? Math.max(0, next) : -1)
      })
      .catch(() => {
        if (current) {
          setResult({ client, query, matches: [], truncated: false, failed: true })
        }
      })
    return () => {
      current = false
      client.cancel('search')
    }
  }, [client, enabled, isSearchOpen, query, setActiveMatchIndex, setMatchCount])
  const resolved = result?.client === client && result.query === query ? result : null
  return {
    matches: resolved?.matches ?? [],
    truncated: resolved?.truncated ?? false,
    failed: resolved?.failed ?? false,
    pending: enabled && isSearchOpen && query.length > 0 && !resolved
  }
}
