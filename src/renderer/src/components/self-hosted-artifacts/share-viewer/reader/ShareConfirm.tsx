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
      <DialogContent className="share-dialog" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <button type="button" className="share-button" onClick={onClose}>
            {t('auto.components.selfHostedArtifacts.shareViewer.commentCancel', 'Cancel')}
          </button>
          <button
            type="button"
            className="share-button is-danger"
            onClick={() => {
              onClose()
              onConfirm()
            }}
          >
            {t('markdownReader.page.confirmDelete', 'Delete')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
