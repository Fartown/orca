import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import { flash } from '../layout/flash'
import { scrollerTop } from '../layout/scroller-box'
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

/** Where `scroller` has to be to show a change; null when it is not there. */
export function changeTop({ scroller, body }: Text, at: number): number | null {
  const change = changesIn(body)[at]
  // Of a long list, the item.
  const target = change?.querySelector('.orca-added, .orca-removed') ?? change
  if (!target) {
    return null
  }
  const down = scroller.scrollTop + target.getBoundingClientRect().top - scrollerTop(scroller)
  // One near the start is seen from there; a little further would cut the line below the title.
  return down < scroller.clientHeight / 2 ? 0 : down - Math.max(scroller.clientHeight / 4, 160)
}

export const flashChange = (body: HTMLElement, at: number): void => flash(changesIn(body)[at])

export function showChange(view: Text, at: number): void {
  const top = changeTop(view, at)
  if (top !== null) {
    view.scroller.scrollTo({ top: Math.max(0, top), behavior: motionSafeScrollBehavior() })
    flashChange(view.body, at)
  }
}
