import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useWritableLocalTaskEndpoints } from '@/local-tasks/local-tasks-domain-store'
import { LocalTaskProjectCreator } from './LocalTaskProjectCreator'

/** One task project per repository that has none, from a recommendation card or the task home. */
export function LocalTaskProjectCreatorDialog({
  open,
  onOpenChange
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const writable = useWritableLocalTaskEndpoints().length > 0
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {t('localTasks.projects.generateTitle', 'Projects for your repositories')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'localTasks.projects.generateDescription',
              'One task project per repository that has none yet. Sessions there can then be suggested tasks.'
            )}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <LocalTaskProjectCreator writable={writable} onDone={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
