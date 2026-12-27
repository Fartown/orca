import { useEffect, useEffectEvent, useRef } from 'react'
import { isMatchInView, isOfMatchPads } from '../../../markdown-reader/find/match-pads'
import { isNotBefore } from '../../../markdown-reader/find/match-order'
import { useReaderSession } from '../../../markdown-reader/reader-session'
import { wantWords } from '@/markdown-embed-blocks/words-wanted'
import { revealSideways, upperPlaceOf } from '../../../markdown-reader/headings-on-screen'
import type { MarkdownPreviewFoundation } from '../surface/use-markdown-preview-foundation'
import {
  applyMarkdownPreviewSearchHighlights,
  clearMarkdownPreviewSearchHighlights,
  setActiveMarkdownPreviewSearchMatch
} from './markdown-preview-search'

/** From here on a match is not under the find bar. */
const BELOW_BAR = 80

export function useMarkdownPreviewDomSearch(
  foundation: MarkdownPreviewFoundation,
  disabled: boolean
): void {
  const {
    rootRef,
    bodyRef,
    searchInstanceRef,
    isSearchOpen,
    matchesRef,
    query,
    renderedContent,
    setActiveMatchIndex,
    setMatchCount,
    setSearchRevision,
    activeMatchIndex,
    matchCount,
    searchRevision
  } = foundation
  const session = useReaderSession()
  const isLooking = isSearchOpen && !disabled && query.trim() !== ''
  useEffect(
    () => (isLooking && bodyRef.current ? wantWords(bodyRef.current) : undefined),
    [bodyRef, isLooking]
  )
  /** The text changed, not what the reader looks for: it stays where they scrolled it to. */
  const isRefresh = useRef(false)
  /** Goes on from the match it was at; else from what is on the screen. */
  const matchToStartAt = useEffectEvent((matches: readonly Range[]): number => {
    const before = matchesRef.current[activeMatchIndex]
    const top = rootRef.current?.getBoundingClientRect().top ?? 0
    const next = matches.findIndex((match) =>
      before?.startContainer.isConnected
        ? isNotBefore(match, before)
        : match.getBoundingClientRect().top >= top + BELOW_BAR
    )
    return matches.length === 0 ? -1 : Math.max(0, next)
  })

  useEffect(() => {
    const body = bodyRef.current
    if (disabled || !body) {
      return
    }

    const instanceId = searchInstanceRef.current

    if (!isSearchOpen) {
      matchesRef.current = []
      setMatchCount(0)
      clearMarkdownPreviewSearchHighlights(instanceId)
      return
    }

    const search = (): void => {
      const matches = applyMarkdownPreviewSearchHighlights(instanceId, body, query)
      const next = matchToStartAt(matches)
      matchesRef.current = matches
      setMatchCount(matches.length)
      setSearchRevision((value) => value + 1)
      setActiveMatchIndex(next)
    }
    search()
    // Drawings come later, and a comparison writes other words into the text.
    let frame = 0
    const mutations = new MutationObserver((records) => {
      if (!records.every(isOfMatchPads)) {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          isRefresh.current = true
          search()
        })
      }
    })
    mutations.observe(body, { childList: true, characterData: true, subtree: true })

    return () => {
      cancelAnimationFrame(frame)
      mutations.disconnect()
      clearMarkdownPreviewSearchHighlights(instanceId)
    }
  }, [
    bodyRef,
    disabled,
    isSearchOpen,
    matchesRef,
    query,
    renderedContent,
    searchInstanceRef,
    setActiveMatchIndex,
    setMatchCount,
    setSearchRevision
  ])

  useEffect(() => {
    if (disabled) {
      return
    }
    setActiveMarkdownPreviewSearchMatch(
      searchInstanceRef.current,
      matchesRef.current,
      activeMatchIndex,
      { scrollIntoView: false }
    )
    const match = matchesRef.current[activeMatchIndex]
    const container = rootRef.current
    const isAskedFor = !isRefresh.current
    isRefresh.current = false
    if (match && container && isAskedFor) {
      session?.update({ isUnderWay: true })
      revealSideways(match.startContainer.parentElement, [match.getBoundingClientRect()])
      if (!isMatchInView(match)) {
        container.scrollTo({ top: upperPlaceOf(container, match.getBoundingClientRect()) })
      }
    }
  }, [
    activeMatchIndex,
    disabled,
    matchCount,
    matchesRef,
    rootRef,
    searchInstanceRef,
    searchRevision,
    session
  ])
}
