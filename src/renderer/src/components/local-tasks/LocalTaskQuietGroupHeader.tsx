import { ChevronDown, ChevronRight, Clock } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

/** The list's last heading: started work quiet for a week; no +, since nothing is created into it. */
export function LocalTaskQuietGroupHeader({
  count,
  collapsed,
  onToggle
}: {
  count: number
  collapsed: boolean
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex h-8 items-center gap-2 border-b border-border/40 bg-muted/30 pr-2 pl-2">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium text-foreground"
      >
        {collapsed ? (
          <ChevronRight className="size-3.5 text-muted-foreground" />
        ) : (
          <ChevronDown className="size-3.5 text-muted-foreground" />
        )}
        <Clock className="size-3.5 text-muted-foreground" />
        <span className="truncate">{t('localTasks.list.quiet', 'Quiet lately')}</span>
        <span className="text-2xs tabular-nums text-muted-foreground">{count}</span>
        <span className="truncate text-2xs font-normal text-muted-foreground">
          {t(
            'localTasks.list.quietHint',
            'Nothing new for 7 days; the status stays. A new session moves it back to its group.'
          )}
        </span>
      </button>
    </div>
  )
}
