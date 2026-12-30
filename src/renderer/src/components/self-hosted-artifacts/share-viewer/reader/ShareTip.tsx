import { useState, type ReactElement } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** The name of a button that has only an icon. */
export function ShareTip({
  label,
  keys,
  isOff = false,
  children
}: {
  label: string
  keys?: string
  /** What the button opened is where the tip would be. */
  isOff?: boolean
  children: ReactElement
}): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <Tooltip delayDuration={300} open={isOpen && !isOff} onOpenChange={setIsOpen}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
        {keys ? <span className="ml-1.5">{keys}</span> : null}
      </TooltipContent>
    </Tooltip>
  )
}
