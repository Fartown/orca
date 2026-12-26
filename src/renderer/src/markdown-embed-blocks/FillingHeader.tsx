import type React from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useWindowButtons } from './use-filling-window'

/** The top row of a block that fills the window: what it is, and the way back. */
export function FillingHeader({
  title,
  onExit,
  isCard = false
}: {
  title: string | undefined
  onExit: () => void
  /** Away from the window's own buttons, unless the window is narrow. */
  isCard?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const windowButtons = useWindowButtons()
  const label = t('markdownEmbedBlocks.exitFullScreen', 'Close')
  const besideButtons = cn(isCard && 'md:hidden')
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border pr-2 pl-4 text-[13px] md:pl-5">
      {windowButtons.start ? (
        <div className={besideButtons}>
          <div aria-hidden className="titlebar-traffic-light-pad" />
        </div>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {/* The box is for the size: a finger needs more than a pointer. */}
      <div className="flex shrink-0 [&>button]:size-8 [&>button]:rounded-full pointer-coarse:[&>button]:size-10">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          title={label}
          onClick={onExit}
        >
          <X className="size-4" />
        </Button>
      </div>
      {windowButtons.end ? (
        <div className={besideButtons}>
          <div aria-hidden className="window-controls-titlebar-spacer" />
        </div>
      ) : null}
    </div>
  )
}
