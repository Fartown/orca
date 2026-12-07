import { lazy, Suspense, useMemo, useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { recommendLocalTaskProjects } from '@/local-tasks/local-task-project-recommendations'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'

const LocalTaskProjectCreatorDialog = lazy(() =>
  import('./LocalTaskProjectCreatorDialog').then((module) => ({
    default: module.LocalTaskProjectCreatorDialog
  }))
)

/**
 * One line on the task home while some repositories still have no task project: sessions there get
 * no suggested task. Shown only where a library offers suggestions.
 */
export function LocalTaskUnprojectedReposHint(): React.JSX.Element | null {
  const t = useTranslate()
  const orcaProjects = useAppStore((state) => state.projects)
  const taskProjects = useLocalTasksDomain((state) => state.projects)
  const offered = useLocalTasksDomain((state) =>
    state.partitions.some((partition) => partition.recommendationsSupported)
  )
  const missing = useMemo(
    () => recommendLocalTaskProjects(orcaProjects, taskProjects).length,
    [orcaProjects, taskProjects]
  )
  const [open, setOpen] = useState(false)
  if (!offered || taskProjects.length === 0 || missing === 0) {
    return null
  }
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground"
    >
      <FolderPlus className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        {t(
          'localTasks.projects.missingHint',
          '{{count}} repositories have no task project, so their sessions get no suggested task.',
          {
            count: missing,
            defaultValue_one:
              '{{count}} repository has no task project, so its sessions get no suggested task.'
          }
        )}
      </span>
      <Button variant="ghost" size="xs" onClick={() => setOpen(true)}>
        {t('localTasks.recommend.generateProjects', 'Make projects for every repository…')}
      </Button>
      {open ? (
        <Suspense fallback={null}>
          <LocalTaskProjectCreatorDialog open onOpenChange={setOpen} />
        </Suspense>
      ) : null}
    </div>
  )
}
