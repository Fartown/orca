import MermaidBlock, {
  type RenderedMermaidDiagram
} from '@/components/editor/diagrams/MermaidBlock'
import { embedFileHref, type EmbedFiles } from '@/markdown-embed-blocks/embed-files'
import type { EmbedSurface } from '@/markdown-embed-blocks/embed-surface'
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

const files: EmbedFiles = {
  key: (path) => sharedFile(path)?.href ?? null,
  async read(path) {
    const response = await fetch(sharedFile(path) ?? '').catch(() => null)
    if (!response) {
      return null
    }
    if (!response.ok) {
      throw new Error(`${response.status}`)
    }
    return response.text()
  },
  subscribe: () => () => undefined
}

const openDiagram = ({ svg }: RenderedMermaidDiagram): void => {
  openAppHttpLink(URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })))
}

export const renderShareMermaid = (source: string): React.JSX.Element => (
  <MermaidBlock content={source} onExpand={openDiagram} />
)

export const SHARE_EMBED_SURFACE: EmbedSurface = {
  // A shared page shows one document for as long as it is open, and never puts a block away.
  document: null,
  files,
  renderMermaid: renderShareMermaid
}
