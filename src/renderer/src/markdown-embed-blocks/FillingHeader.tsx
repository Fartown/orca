import type React from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useWindowButtons } from './use-filling-window'

/** The top row of a block that fills the window: the way back, clear of the window's own buttons. */
export function FillingHeader({
  title,
  onExit,
  children
}: {
  title: string | undefined
  onExit: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const windowButtons = useWindowButtons()
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2 text-sm">
      {windowButtons.start ? <div aria-hidden className="titlebar-traffic-light-pad" /> : null}
      {/* The box is for the size: a finger needs more than a pointer. */}
      <div className="flex shrink-0 pointer-coarse:[&>button]:h-11">
        <Button type="button" variant="ghost" size="sm" onClick={onExit}>
          <X className="size-4" />
          {t('markdownEmbedBlocks.exitFullScreen', 'Exit')}
        </Button>
      </div>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{title}</span>
      {children}
      {windowButtons.end ? <div aria-hidden className="window-controls-titlebar-spacer" /> : null}
    </div>
  )
}

/** What is done with a block that fills the window: in its top row, and on a phone at the thumb. */
export function FillingTools({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex shrink-0 items-center gap-0.5 max-md:pointer-coarse:fixed max-md:pointer-coarse:inset-x-0 max-md:pointer-coarse:bottom-[max(--spacing(3),env(safe-area-inset-bottom))] max-md:pointer-coarse:z-10 max-md:pointer-coarse:mx-auto max-md:pointer-coarse:w-fit max-md:pointer-coarse:rounded-full max-md:pointer-coarse:border max-md:pointer-coarse:border-border max-md:pointer-coarse:bg-background max-md:pointer-coarse:px-1 max-md:pointer-coarse:shadow-xs pointer-coarse:[&_button]:h-11 pointer-coarse:[&_button]:min-w-11">
      {children}
    </div>
  )
}
