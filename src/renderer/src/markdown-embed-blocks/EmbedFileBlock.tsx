import type React from 'react'
import { useContext, useRef } from 'react'
import { FileQuestion } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { HTML_BOX_LANGUAGE } from '../../../shared/markdown-embed-blocks/embed-language'
import { useEmbedFile } from './embed-files'
import { EmbedSurfaceContext } from './embed-surface'
import { EmbedNote } from './EmbedNote'
import { EmbedSourceBlock, HtmlBoxPlaceholder, type EmbedPlace } from './EmbedSourceBlock'
import { SvgBoard } from './SvgBoard'
import { useNearViewport } from './use-near-viewport'
import { usePrinting } from '@/markdown-embed-blocks/use-printing'

/** A block whose content is in a file beside the document. */
export function EmbedFileBlock({
  language,
  path,
  ...place
}: {
  language: string
  path: string
} & EmbedPlace): React.JSX.Element {
  const t = useTranslate()
  const placeRef = useRef<HTMLDivElement>(null)
  const { files } = useContext(EmbedSurfaceContext)
  const isPage = language === HTML_BOX_LANGUAGE
  // A page keeps its place until it is reached; a drawing is as tall as its file says.
  const near = useNearViewport(placeRef)
  const printing = usePrinting()
  const file = useEmbedFile(files, path, near || printing || !isPage)
  const shown =
    file.state === 'reading' ? (
      isPage ? (
        <HtmlBoxPlaceholder page={async () => files?.read(path) ?? null} reload={file.reread} />
      ) : (
        <div className="mermaid-block" data-picture-coming={path} />
      )
    ) : file.state === 'unreadable' || !file.text.trim() ? (
      <EmbedNote
        icon={<FileQuestion />}
        detail={path}
        action={
          file.state === 'unreadable' ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-orca-export-hide=""
              onClick={() => void file.reread()}
            >
              {t('common.retry', 'Retry')}
            </Button>
          ) : null
        }
      >
        {file.state === 'unreadable'
          ? t('markdownEmbedBlocks.fileUnreadable', 'This file could not be read')
          : t('markdownEmbedBlocks.fileEmpty', 'This file is empty')}
      </EmbedNote>
    ) : language === 'svg' ? (
      <SvgBoard markup={file.text} file={path} reload={file.reread} />
    ) : (
      <EmbedSourceBlock language={language} source={file.text} reread={file.reread} {...place} />
    )
  // Watched whatever stands in it: a page shown from memory is still read again once it is reached.
  return isPage ? (
    <div ref={placeRef} data-page-file={path}>
      {shown}
    </div>
  ) : (
    <>{shown}</>
  )
}
