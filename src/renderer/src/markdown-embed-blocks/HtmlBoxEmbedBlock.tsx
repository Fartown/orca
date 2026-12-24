import type React from 'react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, Code, Maximize2, RotateCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { bumpMermaidViewEpoch } from '@/components/editor/diagrams/mermaid-view-epoch'
import { useNativeChatVisualTheme } from '@/components/native-chat/media/visuals/use-native-chat-visual-theme'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  parseHtmlBoxPage,
  readHtmlBoxTraits
} from '../../../shared/markdown-embed-blocks/html-box-page'
import { EmbedBlockToolbar } from './EmbedBlockToolbar'
import { HtmlBoxFrame } from './HtmlBoxFrame'
import { readHtmlBoxHeight, rememberHtmlBoxHeight } from './html-box-heights'
import { useNearViewport } from './use-near-viewport'
import { usePointedBlock } from './use-pointed-block'

const EDIT_SETTLE_MS = 600
const COPIED_MS = 1_500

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

type PageState = 'loading' | 'shown' | 'left'

/** An `html-box` fence: a web page that runs in the document, as tall as it needs to be. */
export function HtmlBoxEmbedBlock({
  source,
  className
}: {
  source: string
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const boxRef = useRef<HTMLDivElement>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const near = useNearViewport(boxRef)
  const [pointed, onPointer] = usePointedBlock(boxRef)
  const theme = useNativeChatVisualTheme(boxRef)
  const settled = useSettledSource(source)
  const page = useMemo(() => parseHtmlBoxPage(settled), [settled])
  const traits = useMemo(() => readHtmlBoxTraits(page), [page])
  const [height, setHeight] = useState(() => readHtmlBoxHeight(settled, traits))
  const [filling, setFilling] = useState(false)
  const [copied, setCopied] = useState(false)
  // A page is run again by giving it a new key; what it stored is kept outside it.
  const [attempt, setAttempt] = useState(0)
  const runKey = `${attempt}:${settled}`
  const [seen, setSeen] = useState<{ run: string; state: PageState }>({
    run: runKey,
    state: 'loading'
  })
  const state = seen.run === runKey ? seen.state : 'loading'
  const reload = (): void => setAttempt((count) => count + 1)

  // Chat rows re-measure only when a block reports that its size has changed.
  useLayoutEffect(() => {
    bumpMermaidViewEpoch()
    return bumpMermaidViewEpoch
  }, [height, state])

  // The page joins the top layer to fill the window: its frame keeps its parent and keeps running.
  useLayoutEffect(() => {
    const surface = surfaceRef.current
    if (surface && filling !== surface.matches(':popover-open')) {
      if (filling) {
        surface.showPopover()
        surface.querySelector('iframe')?.focus()
      } else {
        surface.hidePopover()
      }
    }
  }, [filling])

  useEffect(() => {
    if (!copied) {
      return
    }
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS)
    return () => window.clearTimeout(timer)
  }, [copied])

  const fill = (): void => {
    // Leaving full screen gives focus back to whatever had it.
    expandRef.current?.focus({ preventScroll: true })
    setFilling(true)
  }
  const fitted = traits.heightMode === 'auto' && height !== null
  const reloadLabel = t('markdownEmbedBlocks.reload', 'Reload')
  const copyLabel = t('markdownEmbedBlocks.copySource', 'Copy source')
  return (
    <div
      ref={boxRef}
      data-html-box={state}
      data-pointed={pointed || undefined}
      className={cn('group/embed relative my-3', className)}
    >
      <EmbedBlockToolbar>
        <Button ref={expandRef} type="button" variant="ghost" size="xs" onClick={fill}>
          <Maximize2 className="size-3.5" />
          {t('markdownEmbedBlocks.fullScreen', 'Full screen')}
        </Button>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={reloadLabel}
          title={reloadLabel}
          onClick={reload}
        >
          <RotateCw className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={copyLabel}
          title={copyLabel}
          onClick={() =>
            void window.api.ui.writeClipboardText(source).then(
              () => setCopied(true),
              () => undefined
            )
          }
        >
          {copied ? <Check className="size-3.5" /> : <Code className="size-3.5" />}
        </Button>
      </EmbedBlockToolbar>
      {/* Keeps the page's place while it fills the window, so the document does not jump. */}
      <div
        className={cn(
          'min-h-6 w-full rounded-md ring-1 ring-transparent transition-shadow group-hover/embed:ring-ring group-data-[pointed]/embed:ring-ring',
          !fitted && 'aspect-video'
        )}
        style={fitted ? { height } : undefined}
      >
        <div
          ref={surfaceRef}
          popover="auto"
          onToggle={(event) => event.newState === 'closed' && setFilling(false)}
          className={cn(
            'm-0 border-0 p-0 text-inherit',
            filling
              ? 'fixed inset-0 flex h-dvh max-h-none w-dvw max-w-none flex-col overflow-hidden bg-background'
              : 'static! block! size-full overflow-hidden rounded-md bg-transparent'
          )}
        >
          {filling ? (
            <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2 text-sm">
              <Button type="button" variant="ghost" size="sm" onClick={() => setFilling(false)}>
                <X className="size-4" />
                {t('markdownEmbedBlocks.exitFullScreen', 'Exit')}
              </Button>
              <span className="min-w-0 truncate text-muted-foreground">{traits.title}</span>
            </div>
          ) : null}
          <div className={cn('relative', filling ? 'min-h-0 flex-1' : 'size-full')}>
            {near && state !== 'left' ? (
              <HtmlBoxFrame
                key={runKey}
                page={page}
                traits={traits}
                theme={theme}
                filling={filling}
                shown={state === 'shown'}
                onHeight={(reported) => {
                  // Full screen has a height of its own; the document's waits for the page's return.
                  if (!filling) {
                    rememberHtmlBoxHeight(settled, reported)
                    setHeight(reported)
                  }
                }}
                onShown={() => setSeen({ run: runKey, state: 'shown' })}
                onLeft={() => setSeen({ run: runKey, state: 'left' })}
                onEscape={() => setFilling(false)}
                onPointer={onPointer}
              />
            ) : null}
            {state === 'shown' ? null : (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                {state === 'loading' ? (
                  <>
                    <LoadingSpinner className="size-4" />
                    {t('markdownEmbedBlocks.loading', 'Loading…')}
                  </>
                ) : (
                  <>
                    {t('markdownEmbedBlocks.pageLeft', 'This page went to another address.')}
                    <Button type="button" variant="outline" size="xs" onClick={reload}>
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
