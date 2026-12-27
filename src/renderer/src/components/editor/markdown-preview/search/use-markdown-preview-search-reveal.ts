import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Components } from 'react-markdown'
import type { Virtualizer } from '@tanstack/react-virtual'
import { listenMarkdownPreviewScrollInput } from '../viewport/markdown-preview-scroll-input'
import type { ProgrammaticScrollMarks } from '@/lib/list-interaction/virtualized-scrolling/programmatic-scroll-marks'
import { VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT } from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import { scrollMarkdownPreviewTo } from '../viewport/markdown-preview-anchor-navigation'
import { upperPlaceOf } from '../../../markdown-reader/headings-on-screen'
import { useReaderSession } from '../../../markdown-reader/reader-session'
import type { MarkdownPreviewDocumentClient } from '../document-worker/markdown-preview-document-client'
import type {
  MarkdownPreviewDocumentMatch,
  MarkdownPreviewRenderedBlock
} from '../document-worker/markdown-preview-document-types'
import {
  applyMarkdownPreviewSearchHighlights,
  clearMarkdownPreviewSearchHighlights,
  setActiveMarkdownPreviewSearchMatch,
  type MarkdownPreviewSearchInstance
} from './markdown-preview-search'
import { useMarkdownPreviewAnnotations } from '../review/markdown-preview-annotation-context'

/** What is nearer to an edge of the window than this is brought to a better place. */
const FROM_TOP = 80
const FROM_BOTTOM = 24
const FROM_LEFT = 24

const blockIn = (body: HTMLElement | null, index: number): HTMLElement | null =>
  body?.querySelector<HTMLElement>(`[data-preview-block-index="${index}"]`) ?? null

function isInSight(container: HTMLElement, target: Pick<HTMLElement, 'getBoundingClientRect'>) {
  const { top, bottom } = target.getBoundingClientRect()
  const seen = container.getBoundingClientRect()
  return top >= seen.top + FROM_TOP && bottom <= seen.bottom - FROM_BOTTOM
}

type SearchReveal = {
  client: MarkdownPreviewDocumentClient
  query: string
  match: MarkdownPreviewDocumentMatch | undefined
  settled: boolean
}

export function useMarkdownPreviewSearchReveal({
  client,
  query,
  activeMatch,
  blocks,
  components,
  viewportReady,
  rootRef,
  bodyRef,
  virtualizer,
  searchInstance,
  scrollMarks
}: {
  client: MarkdownPreviewDocumentClient
  query: string
  activeMatch: MarkdownPreviewDocumentMatch | undefined
  blocks: MarkdownPreviewRenderedBlock[] | null
  components: Components
  viewportReady: boolean
  rootRef: RefObject<HTMLDivElement | null>
  bodyRef: RefObject<HTMLDivElement | null>
  virtualizer: Virtualizer<HTMLDivElement, HTMLDivElement>
  searchInstance: MarkdownPreviewSearchInstance
  scrollMarks: ProgrammaticScrollMarks
}): () => void {
  const reveal = useRef<SearchReveal | null>(null)
  /** Its block was only brought to the middle: the match itself has a better place. */
  const isOnTheWay = useRef(false)
  // Why: review-note changes add or remove the block wrapper, detaching the highlighted ranges.
  const annotations = useMarkdownPreviewAnnotations()
  const session = useReaderSession()
  const [navigationRequest, setNavigationRequest] = useState(0)
  const navigate = useCallback(() => {
    reveal.current = null
    setNavigationRequest((request) => request + 1)
  }, [])
  useEffect(() => {
    const container = rootRef.current
    if (!container) {
      return
    }
    const cancel = (): void => {
      reveal.current = { client, query, match: activeMatch, settled: true }
    }
    return listenMarkdownPreviewScrollInput(container, cancel)
  }, [activeMatch, client, query, rootRef])
  useEffect(() => {
    const previous = reveal.current
    if (previous?.client === client && previous.query === query && previous.match === undefined) {
      // Manual input during indexing cancels its first result, while Next can still navigate.
      previous.match = activeMatch
      return
    }
    if (activeMatch) {
      session?.update({ isUnderWay: true })
    }
    const container = rootRef.current
    const drawn = activeMatch && blockIn(bodyRef.current, activeMatch.block)
    // The text stays where it is while the next match is on the screen already.
    if (activeMatch && !(container && drawn && isInSight(container, drawn))) {
      container?.dispatchEvent(new Event(VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT))
      isOnTheWay.current = true
      virtualizer.scrollToIndex(activeMatch.block, { align: 'center' })
    }
  }, [activeMatch, bodyRef, client, navigationRequest, query, rootRef, session, virtualizer])
  useEffect(() => {
    const body = bodyRef.current
    const container = rootRef.current
    if (!body || !container || !blocks) {
      return
    }
    const block = activeMatch ? blockIn(body, activeMatch.block) : null
    const ranges = block
      ? applyMarkdownPreviewSearchHighlights(searchInstance, block, query, { documentOnly: true })
      : []
    if (!block) {
      clearMarkdownPreviewSearchHighlights(searchInstance)
    }
    setActiveMarkdownPreviewSearchMatch(searchInstance, ranges, activeMatch?.occurrence ?? -1, {
      scrollIntoView: false
    })
    const range = ranges[activeMatch?.occurrence ?? -1]
    const previous = reveal.current
    const same =
      previous?.client === client && previous.query === query && previous.match === activeMatch
    if (
      activeMatch &&
      range &&
      viewportReady &&
      !virtualizer.isScrolling &&
      !(same && previous.settled)
    ) {
      const bounds = range.getBoundingClientRect()
      const codeViewport = range.startContainer.parentElement?.closest('pre, .tableWrapper')
      const codeBounds = codeViewport?.getBoundingClientRect()
      const horizontalOffset =
        codeBounds && (bounds.left < codeBounds.left || bounds.right > codeBounds.right)
          ? Math.floor(bounds.left - codeBounds.left - FROM_LEFT)
          : 0
      if (horizontalOffset && codeViewport) {
        codeViewport.scrollTo({ left: codeViewport.scrollLeft + horizontalOffset })
      }
      const top = Math.min(
        upperPlaceOf(container, bounds),
        container.scrollHeight - container.clientHeight
      )
      // At both ends of the document it cannot come nearer to its place.
      const isThere = same && Math.abs(top - container.scrollTop) <= 1
      if ((isInSight(container, range) && !isOnTheWay.current) || isThere) {
        reveal.current = { client, query, match: activeMatch, settled: true }
        container.dispatchEvent(new Event(VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT))
      } else {
        isOnTheWay.current = false
        scrollMarkdownPreviewTo(container, top, scrollMarks)
        reveal.current = { client, query, match: activeMatch, settled: false }
      }
    }
    return () => clearMarkdownPreviewSearchHighlights(searchInstance)
  }, [
    activeMatch,
    annotations,
    blocks,
    bodyRef,
    client,
    components,
    query,
    rootRef,
    searchInstance,
    navigationRequest,
    scrollMarks,
    viewportReady,
    virtualizer,
    virtualizer.isScrolling
  ])
  return navigate
}
