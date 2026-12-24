import React, {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import '@/assets/mermaid-diagrams.css'
import {
  readMermaidDiagramSize,
  rememberMermaidDiagramSize
} from '@/components/editor/diagrams/mermaid-diagram-size-cache'
import { bumpMermaidViewEpoch } from '@/components/editor/diagrams/mermaid-view-epoch'
import { useTranslate } from '@/i18n/use-translate'
import type { MarkdownDiagramEmbedLanguage } from '../../../shared/markdown-embed-blocks/diagram-embed-language'
import { svgDiagrams } from '../../../shared/markdown-embed-blocks/svg-diagram-store'
import { BoardsContext } from './boards-context'
import { SvgBoard } from './SvgBoard'
import { useDocumentDarkMode } from './use-document-dark-mode'
import { ZoomableDiagramImage } from './ZoomableDiagramImage'

type MarkdownDiagramEmbedBlockProps = {
  language: MarkdownDiagramEmbedLanguage
  source: string
  className?: string
  /** Shown until the diagram is drawn, e.g. the fence as code while a chat reply streams. */
  pendingContent?: React.ReactNode
  renderEnabled?: boolean
}

const EDIT_SETTLE_MS = 250

/** A fence that describes a drawing, shown as the drawing. */
export function MarkdownDiagramEmbedBlock(
  props: MarkdownDiagramEmbedBlockProps
): React.JSX.Element {
  const boards = useContext(BoardsContext)
  return boards ? (
    <SvgBoard markup={props.source} source={props.source} />
  ) : (
    <DiagramPicture {...props} />
  )
}

/**
 * A `svg` fence drawn as a picture. It mirrors MermaidBlock's markup and view switches, so each
 * surface frames, measures and searches it as it does a Mermaid diagram.
 */
function DiagramPicture({
  source,
  className,
  pendingContent,
  renderEnabled = true
}: MarkdownDiagramEmbedBlockProps): React.JSX.Element {
  const t = useTranslate()
  const dark = useDocumentDarkMode()
  const drawn = useSyncExternalStore(svgDiagrams.subscribe, () =>
    renderEnabled ? svgDiagrams.read(source, dark) : null
  )
  // Until the current text and scheme are drawn, what is on screen stays.
  const [shown, setShown] = useState(drawn)
  if (drawn && drawn !== shown) {
    setShown(drawn)
  }
  const diagram = renderEnabled ? (drawn ?? shown) : null
  const requestedSource = useRef(source)
  useEffect(() => {
    if (!renderEnabled) {
      return
    }
    if (source === requestedSource.current) {
      void svgDiagrams.draw(source, dark)
      return
    }
    // Why: a fence being typed changes on every key; it is drawn once the text rests.
    const timer = window.setTimeout(() => {
      requestedSource.current = source
      void svgDiagrams.draw(source, dark)
    }, EDIT_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [dark, renderEnabled, source])

  const image = diagram && 'markup' in diagram ? diagram : null
  const invalid = diagram !== null && 'invalid' in diagram

  useEffect(() => {
    if (drawn && 'markup' in drawn && drawn.size) {
      rememberMermaidDiagramSize(source, drawn.size)
    }
  }, [drawn, source])

  const reservedSize = renderEnabled && !image && !invalid ? readMermaidDiagramSize(source) : null
  const view = image ? 'diagram' : invalid ? 'error' : reservedSize ? 'placeholder' : 'pending'
  // Chat rows re-measure only when a diagram block reports that what it shows has changed.
  useLayoutEffect(() => {
    bumpMermaidViewEpoch()
    return bumpMermaidViewEpoch
  }, [view])

  if (view === 'pending' && pendingContent !== undefined) {
    return <>{pendingContent}</>
  }

  const block = image ? (
    <ZoomableDiagramImage markup={image.markup} size={image.size} title="SVG" source={source} />
  ) : invalid ? (
    <div className="mermaid-block">
      <div className="mermaid-error">
        {t('auto.components.editor.MermaidBlock.dcc132e691', 'Diagram error:')}{' '}
        {t('markdownEmbedBlocks.invalidSvg', 'Not a valid SVG image')}
      </div>
      <pre>
        <code>{source}</code>
      </pre>
    </div>
  ) : reservedSize ? (
    <div className="mermaid-block" aria-hidden="true">
      <svg
        viewBox={`0 0 ${reservedSize.width} ${reservedSize.height}`}
        width={reservedSize.width}
        height={reservedSize.height}
      />
    </div>
  ) : (
    // Not drawn yet: empty, as a Mermaid diagram is while its renderer loads.
    <div className="mermaid-block" />
  )
  return className ? <div className={className}>{block}</div> : block
}
