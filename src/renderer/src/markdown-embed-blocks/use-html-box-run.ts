import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject
} from 'react'
import { EmbedSurfaceContext } from '@/markdown-embed-blocks/embed-surface'
import type { NativeChatVisualTheme } from '../../../shared/native-chat/visuals/native-chat-visual-theme'
import { readHtmlBoxHeight } from './html-box-heights'
import type { HtmlBoxHolder, HtmlBoxRun, HtmlBoxRunState } from './html-box-run'
import { closeHtmlBox, leaveHtmlBox, seeHtmlBox, showHtmlBox } from './html-box-runs'
import { takeTurn } from './html-box-turns'

/** A page started ahead of the reader gets this long to draw itself in before it stands still. */
const SETTLE_MS = 2_000

const neverChanges = (): (() => void) => () => undefined

/** The running page of a block: from when the reader first gets close until its place is needed. */
export function useHtmlBoxRun({
  slotRef,
  source,
  reached,
  near,
  filling,
  theme,
  holder
}: {
  slotRef: RefObject<HTMLElement | null>
  source: string
  /** The reader may get to it soon: it should be there by then. */
  reached: boolean
  near: boolean
  filling: boolean
  theme: NativeChatVisualTheme
  holder: Pick<HtmlBoxHolder, 'onEscape' | 'onPointer'>
}): {
  run: HtmlBoxRun | null
  state: HtmlBoxRunState
  /** Ends the page now, and starts it over once `ready`. */
  restart: (ready?: Promise<void>) => void
} {
  const { document: owner, onGesture, beforeLeaving } = useContext(EmbedSurfaceContext)
  const [run, setRun] = useState<HtmlBoxRun | null>(null)
  const [wanted, setWanted] = useState(false)
  useLayoutEffect(
    () =>
      reached && !wanted && slotRef.current
        ? takeTurn(slotRef.current, () => setWanted(true))
        : undefined,
    [reached, slotRef, wanted]
  )
  const [attempt, setAttempt] = useState(0)
  /** The page the reader sees, and the one that takes its place once there is something to see. */
  const shown = useRef<HtmlBoxRun | null>(null)
  const next = useRef<HtmlBoxRun | null>(null)
  const live = useRef({ source, near, filling, theme, holder, onGesture })
  useLayoutEffect(() => {
    live.current = { source, near, filling, theme, holder, onGesture }
  })

  const start = useCallback(
    (isTaken: boolean): HtmlBoxRun | null => {
      const slot = slotRef.current
      return (
        slot &&
        showHtmlBox(
          live.current.source,
          { document: owner, slot, isTaken },
          live.current.theme,
          { gestures: live.current.onGesture !== undefined },
          {
            onEscape: () => live.current.holder.onEscape(),
            onPointer: (over) => live.current.holder.onPointer(over),
            onGesture: (message) => live.current.onGesture?.(message),
            onDropped: () => {
              setRun(null)
              setWanted(false)
              // The reader may be on their way back already.
              setAttempt((count) => count + 1)
            }
          }
        )
      )
    },
    [owner, slotRef]
  )
  const forgetNext = useCallback(() => {
    if (next.current) {
      closeHtmlBox(next.current)
      next.current = null
    }
  }, [])

  // Before paint and before the block's own nodes go: a page can only be moved between two places
  // that are both in the window.
  useLayoutEffect(() => {
    if (!wanted) {
      return
    }
    shown.current = start(false)
    setRun(shown.current)
    const leave = (): void => {
      forgetNext()
      if (shown.current) {
        leaveHtmlBox(shown.current)
        shown.current = null
      }
    }
    const stopWaiting = beforeLeaving?.(leave)
    return () => {
      stopWaiting?.()
      leave()
    }
  }, [attempt, beforeLeaving, forgetNext, start, wanted])

  // A page whose text has changed stays until there is something to see of the new one.
  useLayoutEffect(() => {
    const before = shown.current
    if (!before || before.source === source) {
      return
    }
    const { phase } = before.state()
    if (phase === 'loading' || phase === 'left' || !(live.current.near || live.current.filling)) {
      closeHtmlBox(before)
      shown.current = null
      setRun(null)
      setWanted(false)
      setAttempt((count) => count + 1)
      return
    }
    const page = start(true)
    if (!page) {
      return
    }
    next.current = page
    page.fill(live.current.filling)
    const takeOver = (): void => {
      const { phase } = page.state()
      if (next.current !== page || phase === 'loading') {
        return
      }
      if (phase === 'left') {
        forgetNext()
      } else {
        next.current = null
        shown.current = page
        closeHtmlBox(before)
        setRun(page)
      }
    }
    const stop = page.subscribe(takeOver)
    takeOver()
    return () => {
      stop()
      if (next.current === page) {
        forgetNext()
      }
    }
  }, [forgetNext, source, start])

  const running = useSyncExternalStore(run?.subscribe ?? neverChanges, () => run?.state() ?? null)
  const state = running ?? { phase: 'loading', height: readHtmlBoxHeight(source) }
  useEffect(() => run?.wear(theme), [run, theme])
  useEffect(() => run?.fill(filling), [filling, run])
  useEffect(() => {
    if (!run) {
      return
    }
    if (!near && !filling) {
      const settling = window.setTimeout(() => run.rest(true), SETTLE_MS)
      return () => window.clearTimeout(settling)
    }
    run.rest(false)
    // Leaving it is when it was looked at last.
    return () => seeHtmlBox(run)
  }, [filling, near, run])

  return {
    run,
    state,
    restart: (ready) => {
      if (shown.current) {
        closeHtmlBox(shown.current)
        shown.current = null
      }
      setRun(null)
      void Promise.resolve(ready).then(() => setAttempt((count) => count + 1))
    }
  }
}
