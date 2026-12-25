import { memo, type CSSProperties, type ReactNode } from 'react'
import { RouteShownContext, useRouteShown } from '../navigation/route-shown'

/** What is out of sight is not drawn again before it is back, as a chat behind its terminal is not. */
const AsLastSeen = memo(
  ({ children }: { isSeen: boolean; follows: unknown; children: ReactNode }) => children,
  (before, now) => !now.isSeen && before.follows === now.follows
)

/**
 * Fills its place. While it is not `shown` it is out of sight and out of reach there, no smaller than
 * before: a page that loses its size draws itself for none, and `display: none` would take it away.
 */
export function MobileKeptView({
  shown,
  follows,
  children
}: {
  shown: boolean
  /** What is in it hears of a change of this even while it is not seen. */
  follows?: unknown
  children: ReactNode
}) {
  const isSeen = useRouteShown() && shown
  return (
    <div inert={!shown} style={shown ? PLACE_STYLE : HIDDEN_STYLE}>
      <RouteShownContext value={isSeen}>
        <AsLastSeen isSeen={isSeen} follows={follows}>
          {children}
        </AsLastSeen>
      </RouteShownContext>
    </div>
  )
}

const PLACE_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  flexDirection: 'column'
}
/** Chromium has `inert` from 102 on, and without it this keeps the focus and screen readers out. */
const HIDDEN_STYLE: CSSProperties = { ...PLACE_STYLE, visibility: 'hidden' }
