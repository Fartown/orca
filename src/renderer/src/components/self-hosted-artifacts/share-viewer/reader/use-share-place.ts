import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { revealMarkdownNavigationDetails } from '@/components/editor/markdown/navigation/markdown-navigation-details'
import type { MarkdownTocItem } from '@/components/editor/markdown/navigation/markdown-table-of-contents'
import { findMarkdownPreviewAnchorElement } from '@/components/editor/markdown-preview/viewport/markdown-preview-anchor-navigation'
import { onReading } from '@/components/markdown-reader/contents/use-active-heading'
import { scrollerTop } from '@/components/markdown-reader/layout/scroller-box'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import { replaceShareUrl } from './share-history'
import { readSharePlace, saveSharePlace, takeShareReturn } from './share-place-storage'

/** From here on a document is read. */
const READ = 97
const SAVE_AFTER_MS = 200
const SCROLL_KEYS = /^(?:Arrow(?:Up|Down)|Page(?:Up|Down)|Home|End| )$/

type Target = {
  /** Its heading stays the active one although the end of the text is reached before it. */
  id: string | null
  topOf: () => number | null
}

export type SharePlace = {
  activeId: string | undefined
  /** Goes to a heading or another anchor, and puts it in the address. */
  navigate: (anchor: string) => void
  /** Goes to what `topOf` says, again when pictures above it push it on, until the reader scrolls. */
  goTo: (topOf: () => number | null, behavior?: ScrollBehavior) => void
  /** The reader went elsewhere: nothing is held, and the place it was left at is not offered. */
  release: () => void
  /** The section that the document was left at. */
  lastRead: { title: string; resume: () => void; dismiss: () => void } | null
}

export function useSharePlace({
  scroller: scrollerRef,
  body: bodyRef,
  headings,
  relativePath,
  isReady,
  gap
}: {
  scroller: RefObject<HTMLElement | null>
  body: RefObject<HTMLElement | null>
  headings: readonly MarkdownTocItem[]
  relativePath: string
  isReady: boolean
  /** What is over the text at the top. */
  gap: number
}): SharePlace {
  const [activeId, setActiveId] = useState<string>()
  const [offered, setOffered] = useState<{ id: string; offset: number; title: string } | null>(null)
  const target = useRef<Target | null>(null)

  const align = useCallback(
    (behavior: ScrollBehavior): void => {
      const top = target.current?.topOf()
      if (typeof top === 'number') {
        scrollerRef.current?.scrollTo({ top: Math.max(0, top), behavior })
      }
    },
    [scrollerRef]
  )
  const aim = useCallback(
    (next: Target, behavior: ScrollBehavior): void => {
      target.current = next
      align(behavior)
    },
    [align]
  )
  const start = useCallback(
    (next: Target, behavior: ScrollBehavior = motionSafeScrollBehavior()): void => {
      setOffered(null)
      if (next.id !== null) {
        setActiveId(next.id)
      }
      aim(next, behavior)
    },
    [aim]
  )
  const atAnchor = useCallback(
    (anchor: string, offset: number): Target | null => {
      const body = bodyRef.current
      const element = body && findMarkdownPreviewAnchorElement(body, anchor)
      if (!element) {
        return null
      }
      revealMarkdownNavigationDetails(element)
      const { id } = element
      return {
        id: headings.some((heading) => heading.id === id) ? id : null,
        topOf: () => {
          const scroller = scrollerRef.current
          const now = bodyRef.current && findMarkdownPreviewAnchorElement(bodyRef.current, id)
          return scroller && now
            ? now.getBoundingClientRect().top - scrollerTop(scroller) + scroller.scrollTop + offset
            : null
        }
      }
    },
    [bodyRef, scrollerRef, headings]
  )

  const navigate = useCallback(
    (anchor: string): void => {
      const next = atAnchor(anchor, -gap)
      if (next) {
        replaceShareUrl(`#${anchor}`)
        start(next)
      }
    },
    [atAnchor, gap, start]
  )
  const goTo = useCallback(
    (topOf: () => number | null, behavior?: ScrollBehavior): void =>
      start({ id: null, topOf }, behavior),
    [start]
  )
  const release = useCallback((): void => {
    target.current = null
    setOffered(null)
  }, [])

  const opened = useRef(false)
  useLayoutEffect(() => {
    if (!isReady || opened.current) {
      return
    }
    opened.current = true
    const previous = takeShareReturn() ? readSharePlace(sessionStorage, relativePath) : null
    const linked = location.hash.slice(1)
    const back = previous?.id ? atAnchor(previous.id, previous.offset) : null
    if (previous) {
      aim(back ?? { id: null, topOf: () => previous.offset }, 'instant')
      return
    }
    const next = linked ? atAnchor(linked, -gap) : null
    if (next) {
      aim(next, 'instant')
      return
    }
    // The window is still where the document before this one was left.
    scrollerRef.current?.scrollTo({ top: 0, behavior: 'instant' })
    const saved = readSharePlace(localStorage, relativePath)
    const at = headings.findIndex(({ id }) => id === saved?.id)
    if (saved?.id && at > 0 && saved.progress < READ) {
      setOffered({ id: saved.id, offset: saved.offset, title: headings[at]!.title })
    }
  }, [isReady, relativePath, headings, atAnchor, gap, aim, scrollerRef])

  const isAsking = offered !== null
  useEffect(() => {
    const scroller = scrollerRef.current
    const body = bodyRef.current
    if (!isReady || !scroller || !body) {
      return
    }
    const ids = new Set(headings.map(({ id }) => id))
    let elements: HTMLElement[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    let save = (): void => {}
    const read = (): void => {
      if (!body.isConnected) {
        return
      }
      if (elements.length === 0 || !elements.every((element) => element.isConnected)) {
        elements = [...body.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')].filter(({ id }) =>
          ids.has(id)
        )
      }
      const { scrollTop, scrollHeight, clientHeight } = scroller
      const rest = scrollHeight - clientHeight
      const from = scrollerTop(scroller)
      let reached: { id: string | null; offset: number } = { id: null, offset: scrollTop }
      for (const element of elements) {
        const rect = element.getBoundingClientRect()
        // In a closed section.
        if (rect.height === 0) {
          continue
        }
        if (rect.top - from > gap + 32) {
          break
        }
        reached = { id: element.id, offset: from - rect.top }
      }
      // Near the end, a section that was gone to cannot come up to the top.
      const chosen = elements.find(({ id }) => id === target.current?.id)
      if (chosen) {
        reached = { id: chosen.id, offset: from - chosen.getBoundingClientRect().top }
      }
      const isAtEnd = scrollTop > 0 && scrollTop >= rest - 2
      const seen = (isAtEnd ? headings.at(-1)?.id : reached.id) ?? headings[0]?.id
      setActiveId(target.current?.id ?? seen)
      if (isAsking) {
        // The place it was left at stays until the reader has started again.
        if (scrollTop > clientHeight) {
          setOffered(null)
        }
        return
      }
      save = () => {
        clearTimeout(timer)
        saveSharePlace(relativePath, {
          ...reached,
          progress: rest > 0 ? Math.round((scrollTop / rest) * 100) : 100
        })
      }
      clearTimeout(timer)
      timer = setTimeout(save, SAVE_AFTER_MS)
    }
    const stop = onReading({ scroller, body }, read)
    const sizes = new ResizeObserver(() => align('instant'))
    sizes.observe(body)
    const release = (event: Event): void => {
      if (!(event instanceof KeyboardEvent) || SCROLL_KEYS.test(event.key)) {
        target.current = null
      }
    }
    const onHash = (): void => navigate(location.hash.slice(1))
    const leave = (): void => save()
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown']
    inputs.forEach((type) => window.addEventListener(type, release, { passive: true }))
    window.addEventListener('hashchange', onHash)
    window.addEventListener('pagehide', leave)
    return () => {
      leave()
      clearTimeout(timer)
      stop()
      sizes.disconnect()
      inputs.forEach((type) => window.removeEventListener(type, release))
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('pagehide', leave)
    }
  }, [isReady, relativePath, headings, gap, isAsking, align, navigate, scrollerRef, bodyRef])

  return {
    activeId,
    navigate,
    goTo,
    release,
    lastRead: offered && {
      title: offered.title,
      resume: () => {
        const next = atAnchor(offered.id, offered.offset)
        if (next) {
          start(next)
        }
      },
      dismiss: () => setOffered(null)
    }
  }
}
