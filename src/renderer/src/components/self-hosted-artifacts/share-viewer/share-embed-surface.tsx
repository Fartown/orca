import { CodeXml } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import MermaidBlock, {
  type RenderedMermaidDiagram
} from '@/components/editor/diagrams/MermaidBlock'
import { embedFileHref, type EmbedFiles } from '@/markdown-embed-blocks/embed-files'
import type { EmbedSurface } from '@/markdown-embed-blocks/embed-surface'
import '@/markdown-embed-blocks/layout-blocks.css'
import '@/markdown-embed-blocks/layout-block-notes.css'
import { openAppHttpLink } from './viewer-app-link-shim'

/** The address of a file beside the shared document; only this site's files are shared with it. */
function sharedFile(path: string): URL | null {
  try {
    const url = new URL(embedFileHref(path.replaceAll('\\', '/')), window.location.href)
    return url.origin === window.location.origin ? url : null
  } catch {
    return null
  }
}

const NOT_FOUND = 404

const files: EmbedFiles = {
  key: (path) => sharedFile(path)?.href ?? null,
  async read(path) {
    const response = await fetch(sharedFile(path) ?? '').catch(() => null)
    if (response?.status === NOT_FOUND) {
      throw new Error('Not shared, or not any more')
    }
    // The connection may also break halfway through the file.
    return response?.ok ? response.text().catch(() => null) : null
  },
  subscribe: () => () => undefined
}

/** Long enough for the tab it opens in to have read it. */
const REVOKE_MS = 30_000

const openDiagram = ({ svg }: RenderedMermaidDiagram): void => {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  openAppHttpLink(url)
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS)
}

function DrawingNow(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div role="status" className="share-drawing" data-picture-coming="Mermaid">
      <CodeXml aria-hidden strokeWidth={1.5} />
      {t('markdownReader.page.drawing', 'Drawing the diagram…')}
    </div>
  )
}

export const renderShareMermaid = (source: string): React.JSX.Element => (
  <MermaidBlock content={source} onExpand={openDiagram} pendingContent={<DrawingNow />} />
)

export const SHARE_EMBED_SURFACE: EmbedSurface = {
  // A shared page shows one document for as long as it is open, and never puts a block away.
  document: null,
  files,
  renderMermaid: renderShareMermaid
}
