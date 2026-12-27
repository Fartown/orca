import { Check, ChevronDown, RefreshCw } from 'lucide-react'
import type { MultiRepoRepositoryStatus } from '../../../../shared/project/source-control/multi-repo-source-control-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

/** The "All repos" selection: the project's own panel plus the nested repositories. */
export const PROJECT_SELECTION = 'all'

type NestedReposFilterBarProps = {
  repositories: readonly MultiRepoRepositoryStatus[]
  totalChanges: number
  selectedRepoRoot: string
  onSelectRepoRoot: (root: string) => void
  onRefresh: () => void
  rightSlot: React.ReactNode
}

/** Picks the whole project or one of its nested repositories, by path relative to the project. */
export function NestedReposFilterBar({
  repositories,
  totalChanges,
  selectedRepoRoot,
  onSelectRepoRoot,
  onRefresh,
  rightSlot
}: NestedReposFilterBarProps): React.JSX.Element {
  const t = useTranslate()
  const refreshLabel = t('sourceControl.multiRepo.refresh', 'Refresh repositories')
  const options = [
    {
      root: PROJECT_SELECTION,
      label: t('sourceControl.nestedRepos.allRepos', 'All repos'),
      changes: totalChanges
    },
    ...repositories.map((repo) => ({
      root: repo.rootPath,
      // A relative path tells `apps/web` from `services/web`.
      label: repo.relativePath,
      changes: repo.changes.length
    }))
  ]
  const selected = options.find((option) => option.root === selectedRepoRoot) ?? options[0]

  return (
    <div className="flex items-center gap-1.5 border-b border-border/60 px-3 py-1.5">
      <div className="flex min-w-0 flex-1 items-center">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              className="min-w-0 max-w-full shrink"
              title={selected.label}
            >
              <span className="min-w-0 truncate">{selected.label}</span>
              <ChevronDown className="size-3 shrink-0 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 max-w-[calc(100vw-1rem)]">
            {options.map((option) => (
              <DropdownMenuItem key={option.root} onSelect={() => onSelectRepoRoot(option.root)}>
                <Check
                  className={cn(
                    'size-3.5 shrink-0',
                    option === selected ? 'opacity-100' : 'opacity-0'
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                <span className="shrink-0 font-mono text-2xs tabular-nums text-muted-foreground">
                  {option.changes}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {rightSlot}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onRefresh}
              aria-label={refreshLabel}
            >
              <RefreshCw className="size-3" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{refreshLabel}</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
