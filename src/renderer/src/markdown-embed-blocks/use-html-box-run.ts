import {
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

const neverChanges = (): (() => void) => () => undefined

/** The running page of a block: from when the reader first comes near until its place is needed. */
export function useHtmlBoxRun({
  slotRef,
  source,
  near,
  filling,
  theme,
  holder
}: {
  slotRef: RefObject<HTMLElement | null>
  source: string
  near: boolean
  filling: boolean
  theme: NativeChatVisualTheme
  holder: Pick<HtmlBoxHolder, 'onEscape' | 'onPointer'>
}): { run: HtmlBoxRun | null; state: HtmlBoxRunState; restart: () => void } {
  const { document: owner, onGesture, beforeLeaving } = useContext(EmbedSurfaceContext)
  const [run, setRun] = useState<HtmlBoxRun | null>(null)
  const [wanted, setWanted] = useState(near)
  if (near && !wanted) {
    setWanted(true)
  }
  const [attempt, setAttempt] = useState(0)
  const last = useRef<HtmlBoxRun | null>(null)
  const live = useRef({ theme, holder, onGesture })
  useLayoutEffect(() => {
    live.current = { theme, holder, onGesture }
  })

  // Before paint and before the block's own nodes go: a page can only be moved between two places
  // that are both in the window.
  useLayoutEffect(() => {
    const slot = slotRef.current
    if (!slot || !wanted) {
      return
    }
    if (last.current && last.current.source !== source) {
      closeHtmlBox(last.current)
    }
    const shown = showHtmlBox(
      source,
      { document: owner, slot },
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
    last.current = shown
    setRun(shown)
    const leave = (): void => leaveHtmlBox(shown)
    const stopWaiting = beforeLeaving?.(leave)
    return () => {
      stopWaiting?.()
      leave()
    }
  }, [attempt, beforeLeaving, owner, slotRef, source, wanted])

  const running = useSyncExternalStore(run?.subscribe ?? neverChanges, () => run?.state() ?? null)
  const state = running ?? { phase: 'loading', height: readHtmlBoxHeight(source) }
  useEffect(() => run?.wear(theme), [run, theme])
  useEffect(() => run?.fill(filling), [filling, run])
  useEffect(() => {
    if (!run) {
      return
    }
    run.rest(!near && !filling)
    // Leaving it is when it was looked at last.
    return () => seeHtmlBox(run)
  }, [filling, near, run])

  return {
    run,
    state,
    restart: () => {
      if (run) {
        closeHtmlBox(run)
      }
      setRun(null)
      setAttempt((count) => count + 1)
    }
  }
}
