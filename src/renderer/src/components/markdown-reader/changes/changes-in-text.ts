import {
  motionSafeScrollBehavior,
  readPrefersReducedMotion
} from '@/hooks/theme/usePrefersReducedMotion'
import type { ReaderView } from '../reader-session'

type Text = Pick<ReaderView, 'scroller' | 'body'>

const changesIn = (body: HTMLElement): HTMLElement[] => [
  ...body.querySelectorAll<HTMLElement>('[data-orca-change]')
]

/** The first change that is on the screen or after it, `below` pixels from its top. */
export const nextChange = ({ body }: Text, below: number): number =>
  Math.max(
    0,
    changesIn(body).findIndex((change) => change.getBoundingClientRect().bottom > below)
  )

export function showChange({ scroller, body }: Text, at: number): void {
  const change = changesIn(body)[at]
  if (!change) {
    return
  }
  // Of a long list, the item.
  const target = change.querySelector('.orca-added, .orca-removed') ?? change
  const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  scroller.scrollTo({
    top: Math.max(0, scroller.scrollTop + top - Math.max(scroller.clientHeight / 4, 160)),
    behavior: motionSafeScrollBehavior()
  })
  if (!readPrefersReducedMotion()) {
    change.animate(
      { backgroundColor: ['color-mix(in srgb, currentColor 14%, transparent)', 'transparent'] },
      { duration: 1600, easing: 'ease-in' }
    )
  }
}
