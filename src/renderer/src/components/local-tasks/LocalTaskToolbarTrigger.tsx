import { Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function LocalTaskToolbarTrigger({
  label,
  preload
}: {
  label: string
  preload: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="pane-title"
            size="icon-xs"
            aria-label={label}
            onPointerEnter={preload}
            onFocus={preload}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <Link2 className="size-3" />
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
