import { RefreshCw } from 'lucide-react'
import type { NestedRepoDiscoveryIncompleteReason } from '../../../../shared/nested-repo-source-control/types'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'

/** Says why a bounded scan may have missed repositories, with the way to scan again. */
export function NestedReposIncompleteNotice({
  reason,
  onRefresh
}: {
  reason: NestedRepoDiscoveryIncompleteReason
  onRefresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const message =
    reason === 'depth'
      ? t(
          'sourceControl.nestedRepos.incompleteDepth',
          'Repositories below the scan depth are not listed.'
        )
      : reason === 'repos'
        ? t(
            'sourceControl.nestedRepos.incompleteRepos',
            'Only the first repositories found are listed.'
          )
        : t(
            'sourceControl.nestedRepos.incompleteTime',
            'The scan ran out of time; some repositories may be missing.'
          )
  return (
    <div className="flex items-center gap-2 border-b border-border/60 px-3 py-1.5 text-2xs text-muted-foreground">
      <span className="min-w-0 flex-1">{message}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={onRefresh}
        aria-label={t('sourceControl.multiRepo.refresh', 'Refresh repositories')}
      >
        <RefreshCw className="size-3" />
      </Button>
    </div>
  )
}
