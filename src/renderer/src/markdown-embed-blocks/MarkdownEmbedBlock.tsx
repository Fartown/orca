import type React from 'react'
import type { MarkdownEmbedFence } from './embed-fence'
import { HtmlBoxEmbedBlock } from './HtmlBoxEmbedBlock'
import { MarkdownDiagramEmbedBlock } from './MarkdownDiagramEmbedBlock'

/** A fence shown as what it describes: a page that runs, or a picture. */
export function MarkdownEmbedBlock({ language, source }: MarkdownEmbedFence): React.JSX.Element {
  return language === 'html-box' ? (
    <HtmlBoxEmbedBlock source={source} />
  ) : (
    <MarkdownDiagramEmbedBlock language={language} source={source} />
  )
}
