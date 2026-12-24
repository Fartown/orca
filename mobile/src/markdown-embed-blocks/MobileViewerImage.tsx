import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import { svgMarkupOfDataUri } from '../../../src/shared/markdown-embed-blocks/readable-svg-image'
import { MobilePanZoomImage } from '../files/media/presentation/MobilePanZoomImage'
import type * as BoardStage from './MobileBoardStage'
import { MobileEmbedGuard } from './MobileEmbedGuard'

type StageModule = typeof BoardStage

/** The full-screen viewer's image; a drawing on its own is one the reader can pick things from. */
export function MobileViewerImage(props: ComponentProps<typeof MobilePanZoomImage>) {
  const { uri, swipe } = props
  const markup = useMemo(() => (uri && !swipe ? svgMarkupOfDataUri(uri) : null), [swipe, uri])
  const [stage, setStage] = useState<StageModule | null>(null)
  const [broken, setBroken] = useState<string | null>(null)
  const isDrawing = markup !== null
  useEffect(() => {
    if (!isDrawing) {
      return
    }
    let shown = true
    // Without it the drawing stays the image it already is.
    import('./MobileBoardStage').then(
      (module) => shown && setStage(module),
      () => {}
    )
    return () => {
      shown = false
    }
  }, [isDrawing])
  return stage && markup && broken !== markup ? (
    <MobileEmbedGuard onFault={() => setBroken(markup)}>
      <stage.MobileBoardStage {...props} markup={markup} />
    </MobileEmbedGuard>
  ) : (
    <MobilePanZoomImage {...props} />
  )
}
