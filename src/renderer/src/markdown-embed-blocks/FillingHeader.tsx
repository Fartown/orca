import type React from 'react'
import { useContext } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { EmbedSurfaceContext } from '@/markdown-embed-blocks/embed-surface'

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
  const { windowButtons } = useContext(EmbedSurfaceContext)
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2 text-sm">
      {windowButtons?.start ? <div aria-hidden className="titlebar-traffic-light-pad" /> : null}
      <Button type="button" variant="ghost" size="sm" onClick={onExit}>
        <X className="size-4" />
        {t('markdownEmbedBlocks.exitFullScreen', 'Exit')}
      </Button>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{title}</span>
      {children}
      {windowButtons?.end ? <div aria-hidden className="window-controls-titlebar-spacer" /> : null}
    </div>
  )
}
