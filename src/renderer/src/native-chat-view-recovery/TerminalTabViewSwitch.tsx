import { MessageSquare, SquareTerminal } from 'lucide-react'
import { ContextMenuItem, ContextMenuShortcut } from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'

export function TerminalTabViewSwitch({
  isChatView,
  onToggleViewMode,
  shortcut
}: {
  isChatView: boolean
  onToggleViewMode: () => void
  /** The remappable terminal.toggleNativeChat label; null when unbound. */
  shortcut: string | null
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <ContextMenuItem onSelect={onToggleViewMode}>
      {isChatView ? (
        <SquareTerminal className="size-3.5 shrink-0" />
      ) : (
        <MessageSquare className="size-3.5 shrink-0" />
      )}
      {isChatView
        ? t(
            'components.tab.bar.SortableTabContextMenu.switchToTerminalView',
            'Continue in Terminal'
          )
        : t('terminalChatViewButton.switchToChatView', 'Switch to Chat View')}
      {shortcut ? <ContextMenuShortcut>{shortcut}</ContextMenuShortcut> : null}
    </ContextMenuItem>
  )
}
