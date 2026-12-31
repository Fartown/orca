import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, Ellipsis, type LucideIcon } from 'lucide-react'
import { forceLayoutReflow } from '@/lib/overlay-interaction/force-layout-reflow'
import { useCloseWithBack } from './share-history'
import { ShareTip } from './ShareTip'

export type ShareMenuItem = {
  icon?: LucideIcon
  label: string
  keys?: string
  hint?: string
  /** Set on each item of a menu that one of them is chosen in. */
  isChosen?: boolean
  isDanger?: boolean
  onSelect: () => void
}

const GAP = 6

/** A menu on the browser's own popover, which closes on a press outside and on Escape. */
export function ShareMenu({
  label,
  className = 'share-icon-button',
  trigger,
  groups,
  children,
  below
}: {
  label: string
  className?: string
  /** Instead of the three dots. A button with one has its name in a tip. */
  trigger?: ReactNode
  /** With a line between two of them. */
  groups: readonly (readonly ShareMenuItem[])[]
  /** Settings above the items. */
  children?: ReactNode
  /** And below them. */
  below?: ReactNode
}): React.JSX.Element {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  useCloseWithBack(isOpen, () => menu.current?.hidePopover())
  // Its button goes away with the text.
  useEffect(() => {
    if (!isOpen) {
      return
    }
    const onScroll = ({ target }: Event): void => {
      if (!(target instanceof Node && menu.current?.contains(target))) {
        menu.current?.hidePopover()
      }
    }
    window.addEventListener('wheel', onScroll, { passive: true })
    window.addEventListener('touchmove', onScroll, { passive: true })
    return () => {
      window.removeEventListener('wheel', onScroll)
      window.removeEventListener('touchmove', onScroll)
    }
  }, [isOpen])
  const shown = groups.filter((items) => items.length > 0)
  const opener = (
    <button
      ref={button}
      type="button"
      popoverTarget={id}
      className={className}
      aria-label={label}
      title={trigger ? undefined : label}
    >
      {trigger ?? <Ellipsis aria-hidden />}
    </button>
  )
  return (
    <>
      {trigger ? (
        <ShareTip label={label} isOff={isOpen}>
          {opener}
        </ShareTip>
      ) : (
        opener
      )}
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="share-menu"
        onToggle={({ newState }) => setIsOpen(newState === 'open')}
        onBeforeToggle={(event) => {
          const at = button.current?.getBoundingClientRect()
          if (event.newState !== 'open' || !at) {
            return
          }
          const { style } = event.currentTarget
          // Not shown yet: laid out for a moment, to know how high it is.
          style.display = 'block'
          const { offsetHeight } = event.currentTarget
          style.display = ''
          // Known to be away again, or it would not come in from there.
          forceLayoutReflow(event.currentTarget)
          const below = at.bottom + GAP
          const fits = below + offsetHeight + GAP <= window.innerHeight
          style.top = `${fits ? below : Math.max(GAP, at.top - GAP - offsetHeight)}px`
          style.right = `${window.innerWidth - at.right}px`
          style.setProperty('--share-from', fits ? '-4px' : '4px')
        }}
      >
        {children}
        {shown.map((items, index) => (
          <Fragment key={items[0]!.label}>
            {index > 0 || children ? <hr /> : null}
            {items.map(({ icon: Icon, label: name, keys, hint, isChosen, isDanger, onSelect }) => (
              <button
                key={name}
                type="button"
                aria-pressed={isChosen}
                className={isDanger ? 'share-menu-item is-danger' : 'share-menu-item'}
                onClick={() => {
                  menu.current?.hidePopover()
                  onSelect()
                }}
              >
                {isChosen === undefined ? null : <Check aria-hidden />}
                {Icon ? <Icon aria-hidden /> : null}
                {name}
                {hint ? <small>{hint}</small> : null}
                {keys ? <kbd>{keys}</kbd> : null}
              </button>
            ))}
          </Fragment>
        ))}
        {below ? (
          <>
            <hr />
            {below}
          </>
        ) : null}
      </div>
    </>
  )
}
