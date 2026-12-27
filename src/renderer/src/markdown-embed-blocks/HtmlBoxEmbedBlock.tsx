import type React from 'react'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Code } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { PortalContainerContext } from '@/components/ui/portal-container-context'
import { useWebviewDragPassthroughActive } from '@/components/browser-pane/host-guest/drag/use-webview-drag-passthrough-active'
import { bumpMermaidViewEpoch } from '@/components/editor/diagrams/mermaid-view-epoch'
import { useNativeChatVisualTheme } from '@/components/native-chat/media/visuals/use-native-chat-visual-theme'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { EmbedSurfaceContext } from '@/markdown-embed-blocks/embed-surface'
import { CopySourceButton, EmbedBlockToolbar } from './EmbedBlockToolbar'
import { EmbedIconButton } from './EmbedIconButton'
import { FillingHeader } from './FillingHeader'
import { useFillingWindow } from './use-filling-window'
import { usePageText } from './page-blocks'
import { ReloadPageButton } from './ReloadPageButton'
import { useHtmlBoxRun } from './use-html-box-run'
import { usePointedBlock } from './use-pointed-block'
import { useSettled } from './use-settled'
import { useWholeMoves } from './use-whole-moves'
import { usePrinting } from '@/markdown-embed-blocks/use-printing'
import { useWithinReach } from './use-within-reach'

/** Started this far ahead of the reader. */
const AHEAD = '2000px'
const GONE = '2400px'
/** Set going again this far ahead of them, and told to stand still this far behind. */
const NEAR = '600px'
const FAR = '1000px'

const EDIT_SETTLE_MS = 600

/** An `html-box` fence: a web page that runs in the document, as tall as it needs to be. */
export function HtmlBoxEmbedBlock({
  source,
  reread
}: {
  source: string
  /** Reads the page again from the file it is in, if it is in one; false when that fails. */
  reread?: () => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const { source: sourceView } = useContext(EmbedSurfaceContext)
  const boxRef = useRef<HTMLDivElement>(null)
  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const printing = usePrinting()
  const reached = useWithinReach(boxRef, AHEAD, GONE)
  const near = useWithinReach(boxRef, NEAR, FAR)
  const [pointed, onPointer] = usePointedBlock(boxRef)
  const theme = useNativeChatVisualTheme(boxRef)
  // Over a frame the app would lose the pointer it is dragging a tab or a divider with.
  const dragging = useWebviewDragPassthroughActive(near)
  // Text that is being typed settles first; a file comes whole.
  const typed = useSettled(source, EDIT_SETTLE_MS)
  const [filling, setFilling] = useState(false)
  // Ahead of the page itself, which is told from others by it.
  usePageText(boxRef, source)
  useWholeMoves(boxRef)
  const { run, state, restart } = useHtmlBoxRun({
    slotRef,
    source: reread ? source : typed,
    reached: reached || printing,
    near,
    filling,
    theme,
    holder: { onEscape: () => setFilling(false), onPointer }
  })
  const { phase, height } = state
  // Nothing in it tells the app of its size, or of the pointer over it.
  const isAnswer = phase === 'answered'
  const title = run?.traits.title ?? t('markdownEmbedBlocks.webPage', 'Web page')
  useEffect(() => run?.frame.setAttribute('title', title), [run, title])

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
  const reload = async (): Promise<boolean> => {
    const isRead = !reread || (await reread())
    // There is nothing to keep of one that went elsewhere.
    if (isRead || phase === 'left') {
      restart()
    }
    return isRead
  }
  return (
    <div
      ref={boxRef}
      data-page-block=""
      data-html-box={phase}
      data-pointed={pointed || isAnswer || undefined}
      className="group/embed relative my-3"
    >
      <EmbedBlockToolbar fillRef={expandRef} onFill={fill} reload={reload}>
        <CopySourceButton source={source} />
        {sourceView ? (
          <EmbedIconButton
            data-on-touch=""
            label={t('markdownEmbedBlocks.source', 'Source')}
            aria-pressed={sourceView.isShown}
            variant={sourceView.isShown ? 'secondary' : 'ghost'}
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
              : 'static! block! size-full overflow-clip rounded-md bg-transparent'
          )}
        >
          {filling ? (
            <PortalContainerContext value={surface}>
              <FillingHeader title={title} onExit={() => setFilling(false)}>
                <ReloadPageButton reload={reload} />
                <CopySourceButton source={source} />
              </FillingHeader>
            </PortalContainerContext>
          ) : null}
          <div className={cn('relative', filling ? 'min-h-0 flex-1' : 'size-full')}>
            {/* The page's frame is put here by hand: it can move elsewhere without starting over. */}
            <div
              ref={slotRef}
              className={cn('absolute inset-0', dragging && 'pointer-events-none')}
            />
            {phase === 'shown' || isAnswer ? null : (
              <div className="absolute inset-0 flex p-2 text-sm text-muted-foreground">
                {/* A page can be far taller than the window: its middle may be out of sight. */}
                <div className="sticky inset-y-0 m-auto flex h-[min(100%,40vh)] items-center gap-2">
                  {phase === 'loading' ? (
                    <>
                      <span className="flex items-center gap-2 print:hidden">
                        <LoadingSpinner className="size-4" />
                        {t('common.loading', 'Loading…')}
                      </span>
                      <span className="hidden print:inline">
                        {t(
                          'markdownEmbedBlocks.pageNotExported',
                          'A web page here could not be put into this document.'
                        )}
                      </span>
                    </>
                  ) : (
                    <>
                      {t('markdownEmbedBlocks.pageLeft', 'This page went to another address.')}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void reload()}
                      >
                        {t('markdownEmbedBlocks.reload', 'Reload')}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
