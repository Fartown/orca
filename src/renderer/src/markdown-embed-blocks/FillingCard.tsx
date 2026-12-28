import type React from 'react'
import { FillingHeader } from './FillingHeader'

/** Of the element around a card: the page behind it, and the room at its edges. */
export const FILLING_SURFACE =
  'fixed inset-0 flex h-dvh max-h-none w-dvw max-w-none flex-col gap-4 overflow-hidden bg-[color-mix(in_srgb,var(--foreground)_8%,var(--background))] pb-3 text-foreground md:px-10 md:pt-10 md:pb-5 dark:bg-background [-webkit-app-region:no-drag]'

/** Tab goes round in what fills the window, not on to the text behind it. */
export function keepFocusInside(event: React.KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Tab') {
    return
  }
  const around = event.currentTarget
  const items = [
    ...around.querySelectorAll<HTMLElement>('a[href], button:enabled, input, textarea')
  ].filter((item) => item.getClientRects().length > 0)
  const [first, last] = [items[0], items.at(-1)]
  const focused = document.activeElement
  const isLeaving = event.shiftKey ? focused === first || focused === around : focused === last
  if (isLeaving || !around.contains(focused)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next?.focus()
  }
}

/** A drawing or a picture that fills the window: a card, and what is done with it below, near the thumb. */
export function FillingCard({
  title,
  tools,
  hint,
  beside,
  onExit,
  isOpen = true,
  children
}: {
  title: string
  tools: React.ReactNode
  /** What a pointer and the keys do. */
  hint: string
  /** The way to other pictures: beside the card, or on a phone in its top row. */
  beside?: React.ReactNode
  onExit: () => void
  /** Else only what is on it, which stays the same elements. */
  isOpen?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <>
      <div
        className={
          isOpen
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden bg-background md:rounded-2xl md:shadow-xs md:ring-1 md:ring-border'
            : 'size-full'
        }
      >
        {isOpen ? (
          <FillingHeader title={title} onExit={onExit} isCard>
            {beside}
          </FillingHeader>
        ) : null}
        {children}
      </div>
      {isOpen ? (
        <>
          <div className="flex shrink-0 items-center self-center rounded-full bg-popover p-0.5 shadow-xs ring-1 ring-border [&_button]:h-8 [&_button]:min-w-8 [&_button]:rounded-full pointer-coarse:[&_button]:h-11 pointer-coarse:[&_button]:min-w-11">
            {tools}
          </div>
          <p className="-mt-2 shrink-0 text-center text-xs leading-5 text-muted-foreground pointer-coarse:hidden">
            {hint}
          </p>
        </>
      ) : null}
    </>
  )
}
