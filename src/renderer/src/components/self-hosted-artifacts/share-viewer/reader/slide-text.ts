import { flushSync } from 'react-dom'
import { holdReadingPlace } from '@/components/markdown-reader/layout/hold-reading-place'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'

/** Applies `change` at once, with the same words at the top, then slides the text from where it was. */
export function slideText(
  scroller: HTMLElement | null,
  body: HTMLElement | null,
  change: () => void
): void {
  const from = body?.getBoundingClientRect().left ?? 0
  holdReadingPlace(scroller && body ? { scroller, body, isLong: false } : null, () =>
    flushSync(change)
  )
  const moved = body ? from - body.getBoundingClientRect().left : 0
  if (body && moved !== 0 && !readPrefersReducedMotion()) {
    body.animate(
      { translate: [`${moved}px`, '0'] },
      { duration: 240, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
    )
  }
}
