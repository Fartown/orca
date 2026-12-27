import { type RefObject, useLayoutEffect } from 'react'
import type { HtmlPlacement, HtmlSurface } from './html-comment-surface'

export type HtmlMeasurements = {
  placements: Map<string, HtmlPlacement>
  viewportHeight?: number
}

// Leave cards in the normal scroll flow. Only distribute the spare height between them.
export function useHtmlCardLayout(
  railRef: RefObject<HTMLDivElement | null>,
  webviewRef: RefObject<HtmlSurface | null>,
  measurements: HtmlMeasurements,
  active: string | null,
  narrow: boolean,
  open: boolean,
  order: string
): void {
  useLayoutEffect(() => {
    const rail = railRef.current
    const surface = webviewRef.current
    if (!rail || !surface || !open) {
      return
    }
    const cards = [...rail.querySelectorAll<HTMLElement>('[data-html-position]')]
    const layout = (): void => {
      const style = getComputedStyle(rail)
      const padding = Number.parseFloat(style.paddingTop)
      const gap = Number.parseFloat(style.rowGap)
      const available = rail.clientHeight - padding - Number.parseFloat(style.paddingBottom)
      const box = surface.getBoundingClientRect()
      const scale = measurements.viewportHeight ? box.height / measurements.viewportHeight : 1
      const origin = box.top - rail.getBoundingClientRect().top - padding
      let height = 0
      let pivot = -1
      const entries = cards.map((node, index) => {
        const id = node.dataset.htmlPosition ?? ''
        if (active === id) {
          pivot = index
        }
        const top = measurements.placements.get(id)?.top
        const size = node.offsetHeight
        const start = height
        height += size + gap
        return { node, start, size, target: top === undefined ? undefined : origin + scale * top }
      })
      const free = narrow ? 0 : Math.max(0, available - height + gap)
      const gaps = entries.map(({ start, target }) =>
        target === undefined ? 0 : Math.max(0, Math.min(free, target - start))
      )
      for (let i = pivot - 1; i >= 0; i--) {
        gaps[i] = Math.min(gaps[i]!, gaps[i + 1]!)
      }
      for (let i = Math.max(1, pivot + 1); i < entries.length; i++) {
        gaps[i] = Math.max(gaps[i]!, gaps[i - 1]!)
      }
      entries.forEach(({ node }, i) => {
        node.style.marginTop = `${gaps[i]! - (gaps[i - 1] ?? 0)}px`
      })
      const selected = entries[pivot]
      if (selected && !free) {
        const desired = narrow
          ? 0
          : Math.max(0, Math.min(available - selected.size, selected.target ?? 0))
        rail.scrollTop = Math.max(0, selected.start - desired)
      }
    }
    layout()
    const observer = new ResizeObserver(layout)
    observer.observe(rail)
    observer.observe(surface)
    cards.forEach((card) => observer.observe(card))
    return () => observer.disconnect()
  }, [railRef, webviewRef, measurements, active, narrow, open, order])
}
