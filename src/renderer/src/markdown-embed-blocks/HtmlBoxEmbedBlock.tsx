import type React from 'react'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Code, Maximize2, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useWebviewDragPassthroughActive } from '@/components/browser-pane/host-guest/drag/use-webview-drag-passthrough-active'
import { bumpMermaidViewEpoch } from '@/components/editor/diagrams/mermaid-view-epoch'
import { useNativeChatVisualTheme } from '@/components/native-chat/media/visuals/use-native-chat-visual-theme'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { EmbedSurfaceContext } from '@/markdown-embed-blocks/embed-surface'
import { CopySourceButton, EmbedBlockToolbar, EmbedIconButton } from './EmbedBlockToolbar'
import { FillingHeader } from './FillingHeader'
import { useFillingWindow } from './use-filling-window'
import { useHtmlBoxRun } from './use-html-box-run'
import { usePointedBlock } from './use-pointed-block'
import { useWithinReach } from './use-within-reach'

/** Started this far ahead of the reader, and told to stand still this far behind them. */
const NEAR = '600px'
const FAR = '1000px'

const EDIT_SETTLE_MS = 600

/** Follows `source`, but only once it has stopped changing: each new text runs the page again. */
function useSettledSource(source: string): string {
  const [settled, setSettled] = useState(source)
  useEffect(() => {
    if (source === settled) {
      return
    }
    const timer = window.setTimeout(() => setSettled(source), EDIT_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [settled, source])
  return settled
}

/** An `html-box` fence: a web page that runs in the document, as tall as it needs to be. */
export function HtmlBoxEmbedBlock({
  source,
  className
}: {
  source: string
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const { source: sourceView } = useContext(EmbedSurfaceContext)
  const boxRef = useRef<HTMLDivElement>(null)
  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const near = useWithinReach(boxRef, NEAR, FAR)
  const [pointed, onPointer] = usePointedBlock(boxRef)
  const theme = useNativeChatVisualTheme(boxRef)
  // Over a frame the app would lose the pointer it is dragging a tab or a divider with.
  const dragging = useWebviewDragPassthroughActive(near)
  const settled = useSettledSource(source)
  const [filling, setFilling] = useState(false)
  const { run, state, restart } = useHtmlBoxRun({
    slotRef,
    source: settled,
    near,
    filling,
    theme,
    holder: { onEscape: () => setFilling(false), onPointer }
  })
  const { phase, height } = state
  // Nothing in it tells the app of its size, or of the pointer over it.
  const isAnswer = phase === 'answered'
  const title = run?.traits.title ?? t('markdownEmbedBlocks.webPage', 'Web page')
  useEffect(() => {
    if (run) {
      run.frame.title = title
    }
  }, [run, title])

  // Chat rows re-measure only when a block reports that its size has changed.
  useLayoutEffect(() => {
    bumpMermaidViewEpoch()
    return bumpMermaidViewEpoch
  }, [height, phase])

  // The page joins the top layer to fill the window: its frame keeps its parent and keeps running.
  useLayoutEffect(() => {
    if (surface && filling !== surface.matches(':popover-open')) {
      if (filling) {
        surface.showPopover()
        surface.querySelector('iframe')?.focus()
      } else {
        surface.hidePopover()
      }
    }
  }, [filling, surface])
  useFillingWindow(surface, filling, { close: () => setFilling(false) })

  const fill = (): void => {
    // Leaving full screen gives focus back to whatever had it.
    expandRef.current?.focus({ preventScroll: true })
    setFilling(true)
  }
  const reloadLabel = t('markdownEmbedBlocks.reload', 'Reload')
  return (
    <div
      ref={boxRef}
      data-html-box={phase}
      data-pointed={pointed || isAnswer || undefined}
      className={cn('group/embed relative my-3', className)}
    >
      <EmbedBlockToolbar>
        <Button ref={expandRef} type="button" variant="ghost" size="xs" onClick={fill}>
          <Maximize2 className="size-3.5" />
          {t('markdownEmbedBlocks.fullScreen', 'Full screen')}
        </Button>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
        <EmbedIconButton label={reloadLabel} onClick={restart}>
          <RotateCw className="size-3.5" />
        </EmbedIconButton>
        <CopySourceButton source={source} />
        {sourceView ? (
          <EmbedIconButton
            label={t('markdownEmbedBlocks.source', 'Source')}
            aria-pressed={sourceView.isShown}
            className="aria-pressed:bg-accent"
            onClick={sourceView.toggle}
          >
            <Code className="size-3.5" />
          </EmbedIconButton>
        ) : null}
      </EmbedBlockToolbar>
      {/* Keeps the page's place while it fills the window, so the document does not jump. */}
      <div
        className={cn(
          'min-h-6 w-full rounded-md ring-1 ring-transparent transition-shadow group-hover/embed:ring-ring group-data-[pointed]/embed:ring-ring',
          (height === null || isAnswer) && 'aspect-video'
        )}
        style={height === null ? undefined : isAnswer ? { minHeight: height } : { height }}
      >
        <div
          ref={setSurface}
          popover="auto"
          {...(filling
            ? { role: 'dialog', 'aria-modal': true, 'aria-label': title, 'data-state': 'open' }
            : null)}
          onToggle={(event) => event.newState === 'closed' && setFilling(false)}
          className={cn(
            'm-0 border-0 p-0 text-inherit',
            filling
              ? 'fixed inset-0 flex h-dvh max-h-none w-dvw max-w-none flex-col overflow-hidden bg-background [-webkit-app-region:no-drag]'
              : 'static! block! size-full overflow-hidden rounded-md bg-transparent'
          )}
        >
          {filling ? <FillingHeader title={title} onExit={() => setFilling(false)} /> : null}
          <div className={cn('relative', filling ? 'min-h-0 flex-1' : 'size-full')}>
            {/* The page's frame is put here by hand: it can move elsewhere without starting over. */}
            <div
              ref={slotRef}
              className={cn('absolute inset-0', dragging && 'pointer-events-none')}
            />
            {phase === 'shown' || isAnswer ? null : (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                {phase === 'loading' ? (
                  <>
                    <LoadingSpinner className="size-4" />
                    {t('markdownEmbedBlocks.loading', 'Loading…')}
                  </>
                ) : (
                  <>
                    {t('markdownEmbedBlocks.pageLeft', 'This page went to another address.')}
                    <Button type="button" variant="outline" size="xs" onClick={restart}>
                      {reloadLabel}
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
