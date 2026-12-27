import { MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { isMacPlatform } from '@/lib/keyboard/native-chat-shortcut'
import { useTranslate } from '@/i18n/use-translate'

export function TerminalPaneChatViewButton({
  onSwitch
}: {
  onSwitch: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('terminalChatViewButton.switchToChatView', 'Switch to Chat View')
  const isMac = isMacPlatform()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          // Same class as split so it shares the hover/active reveal.
          className="pane-title-split-trigger"
          aria-label={label}
          onClick={(event) => {
            event.stopPropagation()
            onSwitch()
          }}
        >
          <MessageSquare className="size-3" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
        <ShortcutKeyCombo
          keys={[isMac ? '⌘' : 'Ctrl', isMac ? '⇧' : 'Shift', 'J']}
          className="ml-1.5"
        />
      </TooltipContent>
    </Tooltip>
  )
}
