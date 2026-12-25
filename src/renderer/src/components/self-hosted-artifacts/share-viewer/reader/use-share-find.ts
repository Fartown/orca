import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  applyMarkdownPreviewSearchHighlights,
  clearMarkdownPreviewSearchHighlights,
  setActiveMarkdownPreviewSearchMatch
} from '@/components/editor/markdown-preview/search/markdown-preview-search'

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
export function useShareFind(bodyRef: RefObject<HTMLElement | null>): ShareFind {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<ShareFind['found']>(null)
  const matches = useRef<{ ranges: Range[]; at: number }>({ ranges: [], at: -1 })

  const show = useCallback((at: number, scrollIntoView: boolean): void => {
    const { ranges } = matches.current
    matches.current.at = at
    setActiveMarkdownPreviewSearchMatch(INSTANCE, ranges, at, { scrollIntoView })
    setFound({ at: at + 1, count: ranges.length })
  }, [])
  const locate = useCallback(
    (text: string, scrollIntoView: boolean): void => {
      const body = bodyRef.current
      if (!body || !text.trim()) {
        matches.current = { ranges: [], at: -1 }
        clearMarkdownPreviewSearchHighlights(INSTANCE)
        setFound(null)
        return
      }
      const before = matches.current.ranges[matches.current.at]
      const ranges = applyMarkdownPreviewSearchHighlights(INSTANCE, body, text, {
        documentOnly: true
      })
      const next = ranges.findIndex((range) =>
        before?.startContainer.isConnected
          ? range.compareBoundaryPoints(Range.START_TO_START, before) >= 0
          : range.getBoundingClientRect().bottom > 0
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
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => locate(query, false))
    })
    observer.observe(body, { childList: true, characterData: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [isOpen, query, bodyRef, locate])

  return {
    isOpen,
    query,
    found,
    open: () => {
      setIsOpen(true)
      if (!isOpen) {
        locate(query, false)
      }
    },
    close: () => {
      setIsOpen(false)
      setFound(null)
      matches.current = { ranges: [], at: -1 }
      clearMarkdownPreviewSearchHighlights(INSTANCE)
    },
    search: (text) => {
      setQuery(text)
      locate(text, true)
    },
    step: (by) => {
      const { ranges, at } = matches.current
      if (ranges.length > 0) {
        show((at + by + ranges.length) % ranges.length, true)
      }
    }
  }
}
