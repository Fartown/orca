import type { ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SideToggle } from './SideToggle'
import { useSideAction } from './side-action'

/** The button of a side, in the header when the text has no margin for it. Apart, as a shared page has no such header. */
export function ReaderSideToggle({
  header,
  ...toggle
}: ComponentProps<typeof SideToggle> & { header: Element | null }): React.ReactNode {
  const action = useSideAction(toggle)
  if (!header) {
    return <SideToggle {...toggle} />
  }
  return createPortal(
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="markdown-reader-header-toggle"
          aria-label={action}
          aria-expanded={toggle.isOpen}
          onClick={toggle.onToggle}
        >
          {toggle.children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {action}
      </TooltipContent>
    </Tooltip>,
    header
  )
}
