import { ListChecks } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { cn } from '@/lib/class-names'
import {
  setBotItemsTaskSourceActive,
  useBotItemsTaskSourceChosen
} from './bot-items-task-source-state'

/** Bot items show only while bots are on; turning bots off gives the page back to its sources. */
export function useBotItemsTaskSourceActive(): boolean {
  const chosen = useBotItemsTaskSourceChosen()
  return useBotsEnabled() && chosen
}

export function leaveBotItemsTaskSource(): void {
  setBotItemsTaskSourceActive(false)
}

/** Sits first among the task sources and matches their button recipe. */
export function BotItemsSourceButton(): React.JSX.Element | null {
  const t = useTranslate()
  const enabled = useBotsEnabled()
  const active = useBotItemsTaskSourceActive()
  const label = t('botItemsTaskSource.label', 'Bot items')
  if (!enabled) {
    return null
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => setBotItemsTaskSourceActive(true)}
          data-task-source="bot-items"
          aria-label={label}
          aria-pressed={active}
          className={cn(
            'flex size-6 items-center justify-center rounded-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            active
              ? 'bg-muted text-foreground'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
          )}
        >
          <ListChecks className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
