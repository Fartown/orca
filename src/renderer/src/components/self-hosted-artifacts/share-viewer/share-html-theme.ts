import { probeComputedColor } from '#shared/color/browser-color-probe'
import { luminance, over, type Rgba } from '#shared/color/rgba-contrast'
import { setHtmlSurround } from './reader/share-theme'

function pageIsDark(doc: Document, prefersDark: boolean): boolean {
  const root = getComputedStyle(doc.documentElement)
  const scheme =
    root.colorScheme === 'normal'
      ? doc.querySelector<HTMLMetaElement>('meta[name="color-scheme" i]')?.content
      : root.colorScheme
  const schemes = scheme?.toLowerCase().split(/\s+/)
  const darkCanvas = schemes?.includes('dark') && (prefersDark || !schemes.includes('light'))
  // A document without a color scheme gets the browser's light canvas, even inside a dark frame.
  let ground: Rgba = darkCanvas ? [0, 0, 0, 1] : [255, 255, 255, 1]
  for (const style of [root, getComputedStyle(doc.body)]) {
    const color = probeComputedColor(style.backgroundColor)
    if (color) {
      ground = over(color, ground)
    }
  }
  return luminance(ground) < 0.2
}

export function followHtmlTheme(doc: Document, child: Window): () => void {
  const media = child.matchMedia('(prefers-color-scheme: dark)')
  const sync = (): void => setHtmlSurround(pageIsDark(doc, media.matches))
  const onTransition = (event: TransitionEvent): void => {
    if (event.target === doc.body || event.target === doc.documentElement) {
      sync()
    }
  }
  const changes = new MutationObserver(sync)
  for (const element of [doc.documentElement, doc.body]) {
    changes.observe(element, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme']
    })
  }
  doc.addEventListener('transitionend', onTransition)
  media.addEventListener('change', sync)
  sync()
  return () => {
    changes.disconnect()
    doc.removeEventListener('transitionend', onTransition)
    media.removeEventListener('change', sync)
    setHtmlSurround(null)
  }
}
