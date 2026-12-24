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
  const file = useEmbedFile(files, path, near || !isPage)
  if (file.state === 'reading') {
    return isPage ? <HtmlBoxPlaceholder ref={placeRef} /> : <div className="mermaid-block" />
  }
  if (file.state === 'unreadable' || !file.text.trim()) {
    return (
      <EmbedNote
        icon={<FileQuestion />}
        detail={path}
        action={
          file.state === 'unreadable' ? (
            <Button type="button" variant="outline" size="xs" onClick={file.retry}>
              {t('markdownEmbedBlocks.retry', 'Retry')}
            </Button>
          ) : null
        }
      >
        {file.state === 'unreadable'
          ? t('markdownEmbedBlocks.fileUnreadable', 'This file could not be read')
          : t('markdownEmbedBlocks.fileEmpty', 'This file is empty')}
      </EmbedNote>
    )
  }
  return language === 'svg' ? (
    <SvgBoard markup={file.text} file={path} />
  ) : (
    <EmbedSourceBlock language={language} source={file.text} {...place} />
  )
}
