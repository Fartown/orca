import type React from 'react'
import { useContext, useRef, useState } from 'react'
import { Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { markdownDiagramEmbedLanguage } from '../../../shared/markdown-embed-blocks/diagram-embed-language'
import { HTML_BOX_LANGUAGE } from '../../../shared/markdown-embed-blocks/embed-language'
import { EmbedSurfaceContext } from './embed-surface'
import { EmbedBlockToolbar } from './EmbedBlockToolbar'
import { EmbedGuard } from './EmbedGuard'
import { EmbedNote } from './EmbedNote'
import { lazyModule } from './lazy-module'
import { loadHtmlBox } from './load-html-box'
import { usePageText, type PageText } from './page-blocks'
import { SvgFenceBoard } from './SvgBoard'

const htmlBoxModule = lazyModule(loadHtmlBox)

/** Where a page will be, as tall as pages start out. */
export function HtmlBoxPlaceholder({
  page,
  reload
}: {
  page: PageText
  reload?: () => Promise<boolean>
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  usePageText(ref, page)
  return (
    <div ref={ref} data-page-block="" className="group/embed relative my-3">
      <EmbedBlockToolbar reload={reload} />
      <div className="flex aspect-video w-full items-center justify-center text-muted-foreground">
        <LoadingSpinner className="size-4" />
      </div>
    </div>
  )
}

type HtmlBoxPage = {
  source: string
  /** Reads the page again from the file it is in, if it is in one; false when that fails. */
  reread?: () => Promise<boolean>
}

const asCode = (source: string): React.JSX.Element => (
  <pre>
    <code>{source}</code>
  </pre>
)

function HtmlBox(page: HtmlBoxPage): React.JSX.Element {
  const t = useTranslate()
  const module = htmlBoxModule.useModule()
  const [broken, setBroken] = useState<string | null>(null)
  if (broken === page.source) {
    return asCode(page.source)
  }
  if (module) {
    return (
      <EmbedGuard onFault={() => setBroken(page.source)}>
        <module.HtmlBoxEmbedBlock {...page} />
      </EmbedGuard>
    )
  }
  return module === null ? (
    <EmbedNote
      icon={<Globe />}
      action={
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-orca-export-hide=""
          onClick={() => void htmlBoxModule.retry()}
        >
          {t('common.retry', 'Retry')}
        </Button>
      }
    >
      {t('markdownEmbedBlocks.notLoaded', 'This page could not be loaded')}
    </EmbedNote>
  ) : (
    <HtmlBoxPlaceholder page={page.source} />
  )
}

/** How the place a block stands in wants it shown. */
export type EmbedPlace = {
  className?: string
  /** Shown until the block is, e.g. the fence as code while a chat reply streams. */
  pendingContent?: React.ReactNode
  renderEnabled?: boolean
}

/** Source text shown as what it describes in `language`, or as code when that is nothing we show. */
export function EmbedSourceBlock({
  language,
  source,
  reread,
  ...place
}: { language: string } & HtmlBoxPage & EmbedPlace): React.JSX.Element {
  const { renderMermaid } = useContext(EmbedSurfaceContext)
  if (language === HTML_BOX_LANGUAGE) {
    return place.renderEnabled === false ? (
      <>{place.pendingContent}</>
    ) : (
      <HtmlBox source={source} reread={reread} />
    )
  }
  if (language === 'mermaid' && renderMermaid) {
    return <>{renderMermaid(source)}</>
  }
  return markdownDiagramEmbedLanguage(language) ? (
    <SvgFenceBoard source={source} {...place} />
  ) : (
    asCode(source)
  )
}
