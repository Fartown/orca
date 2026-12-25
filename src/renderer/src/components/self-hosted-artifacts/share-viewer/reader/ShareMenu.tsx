import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { useCloseWithBack } from './share-history'

export type ShareMenuItem = {
  icon: LucideIcon
  label: string
  keys?: string
  isDanger?: boolean
  onSelect: () => void
}

const GAP = 6

/** A menu on the browser's own popover, which closes on a press outside and on Escape. */
export function ShareMenu({
  label,
  className = 'share-icon-button',
  isLabelled = false,
  groups,
  children
}: {
  label: string
  className?: string
  isLabelled?: boolean
  /** With a line between two of them. */
  groups: readonly (readonly ShareMenuItem[])[]
  /** Settings above the items. */
  children?: ReactNode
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
  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        className={className}
        aria-label={label}
        title={label}
      >
        <Ellipsis aria-hidden />
        {isLabelled ? <span>{label}</span> : null}
      </button>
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
          const below = at.bottom + GAP
          const fits = below + offsetHeight + GAP <= window.innerHeight
          style.top = `${fits ? below : Math.max(GAP, at.top - GAP - offsetHeight)}px`
          style.right = `${window.innerWidth - at.right}px`
        }}
      >
        {children}
        {shown.map((items, index) => (
          <Fragment key={items[0]!.label}>
            {index > 0 || children ? <hr /> : null}
            {items.map(({ icon: Icon, label: name, keys, isDanger, onSelect }) => (
              <button
                key={name}
                type="button"
                className={isDanger ? 'share-menu-item is-danger' : 'share-menu-item'}
                onClick={() => {
                  menu.current?.hidePopover()
                  onSelect()
                }}
              >
                <Icon aria-hidden />
                {name}
                {keys ? <kbd>{keys}</kbd> : null}
              </button>
            ))}
          </Fragment>
        ))}
      </div>
    </>
  )
}
