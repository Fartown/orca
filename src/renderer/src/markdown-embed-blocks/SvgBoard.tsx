import React, { useMemo } from 'react'
import '@/assets/mermaid-diagrams.css'
import { useTranslate } from '@/i18n/use-translate'
import { escapeLiteralPercent } from '../../../shared/file-links/file-uri-path'
import { readSvgEmbedImage } from '../../../shared/markdown-embed-blocks/svg-embed-source'
import { BoardBlock } from './BoardBlock'
import type { EmbedPlace } from './EmbedSourceBlock'
import { useSettled } from './use-settled'

const EDIT_SETTLE_MS = 250

const titleIn = (markup: string): string =>
  /<title[^>]*>([^<]*)<\/title>/.exec(markup)?.[1].trim() ?? ''

function nameOfFile(path: string): string {
  const name = path.replace(/^.*[\\/]/, '').replace(/\.svg$/i, '')
  try {
    return decodeURIComponent(escapeLiteralPercent(name))
  } catch {
    return name
  }
}

/** SVG source as a board; source that is not one drawing is shown as it was written. */
export function SvgBoard({
  markup: written,
  title,
  file,
  source,
  outdated,
  reload,
  onModifierClick
}: {
  markup: string
  /** What the document calls it, ahead of the name the drawing has for itself. */
  title?: string
  /** The file it is from, which names it when nothing else does. */
  file?: string
  /** Set for a fence, whose text can be copied. */
  source?: string
  /** Its source has changed since: an export waits for the next drawing. */
  outdated?: boolean
  /** Reads the file it is from again; false when that fails. */
  reload?: () => Promise<boolean>
  /** Handles a modified click on it; true when it did, so the board does not open. */
  onModifierClick?: (event: React.MouseEvent<HTMLDivElement>) => boolean
}): React.JSX.Element {
  const t = useTranslate()
  const image = useMemo(() => readSvgEmbedImage(written), [written])
  const board = t('markdownEmbedBlocks.board', 'Board')
  if (!image) {
    return (
      <div className="mermaid-block" data-picture-coming={outdated ? board : undefined}>
        <div className="mermaid-error">
          <span>{t('auto.components.editor.MermaidBlock.dcc132e691', 'Diagram error:')} </span>
          {t('markdownEmbedBlocks.invalidSvg', 'Not a valid SVG image')}
        </div>
        <pre>
          <code>{written}</code>
        </pre>
      </div>
    )
  }
  return (
    <BoardBlock
      markup={image.markup}
      size={image.size}
      title={title || titleIn(image.markup) || (file && nameOfFile(file)) || board}
      source={source}
      outdated={outdated}
      reload={reload}
      onModifierClick={onModifierClick}
    />
  )
}

function TypedSvgBoard({
  source,
  className
}: {
  source: string
  className?: string
}): React.JSX.Element {
  // The last drawing stays while the next one is typed.
  const settled = useSettled(source, EDIT_SETTLE_MS)
  const board = <SvgBoard markup={settled} source={settled} outdated={settled !== source} />
  return className ? <div className={className}>{board}</div> : board
}

/** A `svg` fence as a board, once the place it stands in wants it drawn. */
export function SvgFenceBoard({
  source,
  className,
  pendingContent,
  renderEnabled = true
}: { source: string } & EmbedPlace): React.JSX.Element {
  return renderEnabled ? (
    <TypedSvgBoard source={source} className={className} />
  ) : (
    <>{pendingContent}</>
  )
}
