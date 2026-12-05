import { SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

// Upstream's pane-header "Show terminal" toggle, moved here so the header stays under its line budget.
export function TerminalPaneShowTerminalButton({
  onShowTerminal
}: {
  onShowTerminal?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="pane-title"
          size="icon-xs"
          aria-label={t('components.native-chat.toggle.showTerminal', 'Show terminal')}
          onClick={(event) => {
            event.stopPropagation()
            onShowTerminal?.()
          }}
        >
          <SquareTerminal className="size-3" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {t('components.native-chat.toggle.showTerminal', 'Show terminal')}
      </TooltipContent>
    </Tooltip>
  )
}
