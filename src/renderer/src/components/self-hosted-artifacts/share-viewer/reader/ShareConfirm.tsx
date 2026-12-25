import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useCloseWithBack } from './share-history'

/** Before something goes that nobody can bring back. */
export function ShareConfirm({
  title,
  description,
  onConfirm,
  onClose
}: {
  title: string
  description: string
  onConfirm: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  useCloseWithBack(true, onClose)
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('auto.components.selfHostedArtifacts.shareViewer.commentCancel', 'Cancel')}
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onClose()
              onConfirm()
            }}
          >
            {t('markdownReader.notes.delete', 'Delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
