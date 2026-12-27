import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  applyMarkdownPreviewSearchHighlights,
  clearMarkdownPreviewSearchHighlights,
  setActiveMarkdownPreviewSearchMatch
} from '@/components/editor/markdown-preview/search/markdown-preview-search'
import { revealSideways } from '@/components/markdown-reader/headings-on-screen'
import { shownRect } from '@/components/markdown-reader/find/drawn-words'
import { isNotBefore } from '@/components/markdown-reader/find/match-order'
import { wantWords } from '@/markdown-embed-blocks/words-wanted'
import { isInSight, topToReveal } from './reveal-text'
import type { SharePlace } from './use-share-place'
import { isOfMatchPads } from '@/components/markdown-reader/find/match-pads'

const INSTANCE = {}

export type ShareFind = {
  isOpen: boolean
  /** Kept when it is closed, for the next time. */
  query: string
  /** Null until something is looked for; `at` counts from one, and is zero when nothing is found. */
  found: { at: number; count: number } | null
  open: () => void
  close: () => void
  search: (query: string) => void
  step: (by: 1 | -1) => void
}

/** Finds words in the text, like the browser does, but also in closed sections. */
export function useShareFind(
  bodyRef: RefObject<HTMLElement | null>,
  scrollerRef: RefObject<HTMLElement | null>,
  { goTo, release }: Pick<SharePlace, 'goTo' | 'release'>
): ShareFind {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<ShareFind['found']>(null)
  const matches = useRef<{ ranges: Range[]; at: number }>({ ranges: [], at: -1 })
  /** Not before the reader asked for words that were kept. */
  const hasLooked = useRef(false)

  const show = useCallback(
    (at: number, scrollIntoView: boolean): void => {
      const { ranges } = matches.current
      matches.current.at = at
      setActiveMarkdownPreviewSearchMatch(INSTANCE, ranges, at, { scrollIntoView: false })
      setFound({ at: at + 1, count: ranges.length })
      const range = ranges[at]
      if (!range || !scrollIntoView) {
        return
      }
      revealSideways(range.startContainer.parentElement, [shownRect(range)])
      if (isInSight([shownRect(range)])) {
        release()
        return
      }
      goTo(
        () =>
          scrollerRef.current && range.startContainer.isConnected
            ? topToReveal(scrollerRef.current, shownRect(range))
            : null,
        'instant'
      )
    },
    [goTo, release, scrollerRef]
  )
  const locate = useCallback(
    (text: string, scrollIntoView: boolean): void => {
      const body = bodyRef.current
      hasLooked.current = true
      if (!body || !text.trim()) {
        matches.current = { ranges: [], at: -1 }
        clearMarkdownPreviewSearchHighlights(INSTANCE)
        setFound(null)
        return
      }
      const before = matches.current.ranges[matches.current.at]
      const ranges = applyMarkdownPreviewSearchHighlights(INSTANCE, body, text, {
        isSharedPage: true
      })
      const next = ranges.findIndex((range) =>
        before?.startContainer.isConnected
          ? isNotBefore(range, before)
          : shownRect(range).bottom > 0
      )
      matches.current = { ranges, at: -1 }
      show(ranges.length === 0 ? -1 : Math.max(0, next), scrollIntoView)
    },
    [bodyRef, show]
  )

  useEffect(() => {
    const body = bodyRef.current
    if (!isOpen || !body) {
      return
    }
    // Drawings come later, and a comparison writes other words into the text.
    let frame = 0
    const observer = new MutationObserver((records) => {
      // The boxes under what is found are no other text.
      if (records.every(isOfMatchPads)) {
        return
      }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (hasLooked.current) {
          locate(query, false)
        }
      })
    })
    observer.observe(body, { childList: true, characterData: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [isOpen, query, bodyRef, locate])

  const isLooking = found !== null
  useEffect(
    () => (isLooking && bodyRef.current ? wantWords(bodyRef.current) : undefined),
    [bodyRef, isLooking]
  )

  return {
    isOpen,
    query,
    found,
    // The words of the last time are there, and are looked for when the reader asks.
    open: () => setIsOpen(true),
    close: () => {
      setIsOpen(false)
      setFound(null)
      hasLooked.current = false
      matches.current = { ranges: [], at: -1 }
      clearMarkdownPreviewSearchHighlights(INSTANCE)
    },
    search: (text) => {
      setQuery(text)
      locate(text, true)
    },
    step: (by) => {
      const { ranges, at } = matches.current
      if (!found) {
        locate(query, true)
      } else if (ranges.length > 0) {
        show((at + by + ranges.length) % ranges.length, true)
      }
    }
  }
}
