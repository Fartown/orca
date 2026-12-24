import React, { useRef, useState } from 'react'
import { Maximize2 } from 'lucide-react'
import { PanZoomImageDialog } from '@/components/editor/document-images/PanZoomImageDialog'
import { useTranslate } from '@/i18n/use-translate'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import { svgMarkupDataUri } from '../../../shared/file-preview/svg-document'
import { diagramFences, type DiagramFence } from './paper-diagrams'

// What a browser gives an image that declares no size of its own.
const UNSIZED_IMAGE: PanZoomSize = { width: 300, height: 150 }

/** The colour the drawing sits on in the document, so the viewer and a copied PNG show it the same way. */
function surfaceColor(element: Element): string | undefined {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor
    if (color && color !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(color)) {
      return color
    }
  }
  return undefined
}

/**
 * A drawn diagram that opens in the pan and zoom viewer. The markup is shown through an SVG
 * `image`, which never runs its scripts, under a root `svg` in `.mermaid-block`: every surface
 * already sizes and measures Mermaid diagrams by that shape.
 */
export function ZoomableDiagramImage({
  markup,
  size,
  title,
  fence
}: {
  markup: string
  size: PanZoomSize | null
  title: string
  fence: DiagramFence
}): React.JSX.Element {
  const t = useTranslate()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [viewer, setViewer] = useState<{ background?: string } | null>(null)
  const label = t('auto.components.editor.MermaidBlock.expand', 'Expand diagram')
  const src = svgMarkupDataUri(markup)
  const box = size ?? UNSIZED_IMAGE
  const expand = (): void => {
    const button = buttonRef.current
    // Why: closing the viewer returns focus to whatever was focused when it opened.
    button?.focus({ preventScroll: true })
    setViewer({ background: button ? surfaceColor(button) : undefined })
  }
  return (
    <>
      <div className="group/diagram relative cursor-zoom-in" onClick={expand}>
        <div className="mermaid-block">
          <svg
            ref={(svg) => {
              if (svg) {
                diagramFences.set(svg, fence)
              }
            }}
            viewBox={`0 0 ${box.width} ${box.height}`}
            width={box.width}
            height={box.height}
            role="img"
            aria-label={title}
            className="rounded-md"
          >
            <image href={src} width={box.width} height={box.height} />
          </svg>
        </div>
        <button
          ref={buttonRef}
          type="button"
          data-orca-export-hide="true"
          aria-label={label}
          title={label}
          onClick={(event) => {
            event.stopPropagation()
            expand()
          }}
          className="absolute top-0 right-0 flex size-6 items-center justify-center rounded-md bg-background/80 text-muted-foreground transition-opacity hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none can-hover:opacity-0 can-hover:group-hover/diagram:opacity-100 can-hover:focus-visible:opacity-100"
        >
          <Maximize2 className="size-3.5" />
        </button>
      </div>
      {/* Beside the trigger, not inside it: clicks in a portal still bubble to React ancestors. */}
      {viewer ? (
        <PanZoomImageDialog
          open
          onOpenChange={(open) => !open && setViewer(null)}
          src={src}
          size={size}
          title={title}
          background={viewer.background}
        />
      ) : null}
    </>
  )
}
