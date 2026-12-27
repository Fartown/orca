import { useState } from 'react'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { downloadFile } from '@/markdown-embed-blocks/board/board-export'
import { readImageBlob } from '../../editor/document-images/image-png-export'
import { dataUrlBlob } from './data-url-blob'
import { imageFileName } from './image-file-name'

async function saveImage(src: string, source: string | undefined, title: string | undefined) {
  try {
    const blob = dataUrlBlob(src) ?? (await readImageBlob(src))
    downloadFile(imageFileName(source, title, blob.type), blob)
    return true
  } catch {
    // Another site may not let it be read, but it can be shown.
    if (document.documentElement.classList.contains('is-share-page') && /^https?:/.test(src)) {
      const link = document.createElement('a')
      Object.assign(link, { href: src, target: '_blank', rel: 'noopener' }).click()
      return true
    }
    return false
  }
}

/** In the bar of an opened image: saves the image as it is, not a copy of what is drawn. */
export function DownloadImageButton({
  src,
  source,
  title
}: {
  src: string
  /** What the document says the image is. */
  source: string | undefined
  title: string | undefined
}): React.JSX.Element {
  const t = useTranslate()
  const [isBusy, setIsBusy] = useState(false)
  const label = t('markdownReader.downloadImage', 'Download')
  const download = async (): Promise<void> => {
    setIsBusy(true)
    const isSaved = await saveImage(src, source, title)
    setIsBusy(false)
    if (!isSaved) {
      toast.error(t('markdownReader.downloadFailed', 'The image could not be downloaded'))
    }
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          disabled={isBusy}
          onClick={() => void download()}
        >
          <Download className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
