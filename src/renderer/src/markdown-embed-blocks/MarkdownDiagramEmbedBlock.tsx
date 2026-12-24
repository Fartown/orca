import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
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
import { readSvgEmbedImage } from '../../../shared/markdown-embed-blocks/svg-embed-source'
import { plantUmlDiagrams } from './plantuml-diagrams'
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
const PLANTUML_EDIT_SETTLE_MS = 250

/**
 * A `svg` or `plantuml` fence drawn as a picture. It mirrors MermaidBlock's markup and view
 * switches, so each surface frames, measures and searches it as it does a Mermaid diagram.
 */
export function MarkdownDiagramEmbedBlock({
  language,
  source,
  className,
  pendingContent,
  renderEnabled = true
}: MarkdownDiagramEmbedBlockProps): React.JSX.Element {
  const t = useTranslate()
  const dark = useDocumentDarkMode()
  const drawsPlantUml = renderEnabled && language === 'plantuml'
  const drawn = useSyncExternalStore(plantUmlDiagrams.subscribe, () =>
    drawsPlantUml ? plantUmlDiagrams.read(source, dark) : null
  )
  // Until the current text and scheme are drawn, what is on screen stays.
  const [shown, setShown] = useState(drawn)
  if (drawn && drawn !== shown) {
    setShown(drawn)
  }
  const plantUml = drawsPlantUml ? (drawn ?? shown) : null
  const requestedSource = useRef(source)
  useEffect(() => {
    if (!drawsPlantUml) {
      return
    }
    if (source === requestedSource.current) {
      plantUmlDiagrams.draw(source, dark)
      return
    }
    // Why: a fence being typed changes on every key; the engine draws once the text rests.
    const timer = window.setTimeout(() => {
      requestedSource.current = source
      plantUmlDiagrams.draw(source, dark)
    }, PLANTUML_EDIT_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [dark, drawsPlantUml, source])

  const svg = useMemo(
    () => (renderEnabled && language === 'svg' ? readSvgEmbedImage(source) : null),
    [language, renderEnabled, source]
  )
  const image = language === 'svg' ? svg : plantUml && 'markup' in plantUml ? plantUml : null
  const imageIsCurrent = language === 'svg' || drawn !== null
  const plantUmlError =
    plantUml && 'error' in plantUml
      ? plantUml.line === null
        ? plantUml.error
        : t('markdownEmbedBlocks.errorAtLine', '{{message}} (line {{line}})', {
            message: plantUml.error,
            line: plantUml.line
          })
      : null
  const error = !renderEnabled
    ? null
    : language === 'svg'
      ? svg
        ? null
        : t('markdownEmbedBlocks.invalidSvg', 'Not a valid SVG image')
      : plantUmlError

  useEffect(() => {
    if (imageIsCurrent && image?.size) {
      rememberMermaidDiagramSize(source, image.size)
    }
  }, [image, imageIsCurrent, source])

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
    <ZoomableDiagramImage markup={image.markup} size={image.size} title={TITLES[language]} />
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
