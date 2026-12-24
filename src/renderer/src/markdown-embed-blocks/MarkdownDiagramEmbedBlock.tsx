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
import { BoardsContext } from './boards-context'
import { DIAGRAM_STORES } from './diagram-stores'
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

const TITLES: Record<MarkdownDiagramEmbedLanguage, string> = { svg: 'SVG', plantuml: 'PlantUML' }
const EDIT_SETTLE_MS = 250

/** A fence that describes a drawing, shown as the drawing. */
export function MarkdownDiagramEmbedBlock(
  props: MarkdownDiagramEmbedBlockProps
): React.JSX.Element {
  const boards = useContext(BoardsContext)
  return boards && props.language === 'svg' ? (
    <SvgBoard markup={props.source} source={props.source} />
  ) : (
    <DiagramPicture {...props} />
  )
}

/**
 * A `svg` or `plantuml` fence drawn as a picture. It mirrors MermaidBlock's markup and view
 * switches, so each surface frames, measures and searches it as it does a Mermaid diagram.
 */
function DiagramPicture({
  language,
  source,
  className,
  pendingContent,
  renderEnabled = true
}: MarkdownDiagramEmbedBlockProps): React.JSX.Element {
  const t = useTranslate()
  const dark = useDocumentDarkMode()
  const diagrams = DIAGRAM_STORES[language]
  const drawn = useSyncExternalStore(diagrams.subscribe, () =>
    renderEnabled ? diagrams.read(source, dark) : null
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
      void diagrams.draw(source, dark)
      return
    }
    // Why: a fence being typed changes on every key; it is drawn once the text rests.
    const timer = window.setTimeout(() => {
      requestedSource.current = source
      void diagrams.draw(source, dark)
    }, EDIT_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [dark, diagrams, renderEnabled, source])

  const image = diagram && 'markup' in diagram ? diagram : null
  const error =
    diagram && 'error' in diagram
      ? language === 'svg'
        ? t('markdownEmbedBlocks.invalidSvg', 'Not a valid SVG image')
        : diagram.line === null
          ? diagram.error
          : t('markdownEmbedBlocks.errorAtLine', '{{message}} (line {{line}})', {
              message: diagram.error,
              line: diagram.line
            })
      : null

  useEffect(() => {
    if (drawn && 'markup' in drawn && drawn.size) {
      rememberMermaidDiagramSize(source, drawn.size)
    }
  }, [drawn, source])

  const reservedSize =
    renderEnabled && !image && error === null ? readMermaidDiagramSize(source) : null
  const view = image
    ? 'diagram'
    : error !== null
      ? 'error'
      : reservedSize
        ? 'placeholder'
        : 'pending'
  // Chat rows re-measure only when a diagram block reports that what it shows has changed.
  useLayoutEffect(() => {
    bumpMermaidViewEpoch()
    return bumpMermaidViewEpoch
  }, [view])

  if (view === 'pending' && pendingContent !== undefined) {
    return <>{pendingContent}</>
  }

  const block = image ? (
    <ZoomableDiagramImage
      markup={image.markup}
      size={image.size}
      title={TITLES[language]}
      fence={{ language, source }}
    />
  ) : error !== null ? (
    <div className="mermaid-block">
      <div className="mermaid-error">
        {t('auto.components.editor.MermaidBlock.dcc132e691', 'Diagram error:')} {error}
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
