import React, { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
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
  // Why: a fence being typed changes on every key; the engine draws once the text rests.
  const [settledSource, setSettledSource] = useState(source)
  useEffect(() => {
    if (source === settledSource) {
      return
    }
    const timer = window.setTimeout(() => setSettledSource(source), PLANTUML_EDIT_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [settledSource, source])
  // Until the current text and scheme are drawn, the diagram already on screen stays.
  const plantUml = useSyncExternalStore(plantUmlDiagrams.subscribe, () =>
    drawsPlantUml
      ? (plantUmlDiagrams.read(source, dark) ??
        plantUmlDiagrams.read(settledSource, dark) ??
        plantUmlDiagrams.read(settledSource, !dark))
      : null
  )
  useEffect(() => {
    if (drawsPlantUml) {
      plantUmlDiagrams.draw(settledSource, dark)
    }
  }, [dark, drawsPlantUml, settledSource])

  const svg = useMemo(
    () => (renderEnabled && language === 'svg' ? readSvgEmbedImage(source) : null),
    [language, renderEnabled, source]
  )
  const image = language === 'svg' ? svg : plantUml && 'markup' in plantUml ? plantUml : null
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
    if (image?.size) {
      rememberMermaidDiagramSize(source, image.size)
    }
  }, [image, source])

  const reservedSize =
    renderEnabled && !image && error === null ? readMermaidDiagramSize(source) : null
  const view = image
    ? 'diagram'
    : error !== null
      ? 'error'
      : reservedSize
        ? 'placeholder'
        : 'source'
  // Chat rows re-measure only when a diagram block reports that what it shows has changed.
  useLayoutEffect(() => {
    bumpMermaidViewEpoch()
    return bumpMermaidViewEpoch
  }, [view])

  if (view === 'source' && pendingContent !== undefined) {
    return <>{pendingContent}</>
  }

  const drawn = image ? (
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
    // Not drawn yet and nothing to hold its place: the fence reads as the code it is.
    <div className="mermaid-block">
      <pre>
        <code>{source}</code>
      </pre>
    </div>
  )
  return className ? <div className={className}>{drawn}</div> : drawn
}
