import { useRef, useState, type ReactNode } from 'react'
import {
  getDraggedSplitRatio,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO
} from '@/components/pane-resize/pane-split-drag-ratio'
import { readWorkbenchState, writeWorkbenchState } from './skill-workbench-state'
export function WorkbenchSplit({
  id,
  label,
  initial,
  single,
  left,
  right
}: {
  id: string
  label: string
  initial: number
  single?: boolean
  left: ReactNode
  right: ReactNode
}): React.JSX.Element {
  const [ratio, setRatio] = useState(() => readWorkbenchState(`split${id}`, initial))
  const [dragging, setDragging] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const drag = useRef<{ ratio: number; x: number; left: number; width: number } | null>(null)
  function resize(value: number) {
    const next = Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, value))
    setRatio(next)
    writeWorkbenchState(`split${id}`, next)
  }
  if (single) {
    return <>{left}</>
  }
  return (
    <div ref={container} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden" style={{ flex: ratio }}>
        {left}
      </div>
      <div
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuemin={15}
        aria-valuemax={85}
        className={`tab-group-split-resize-handle is-vertical is-thin [--split-divider:var(--border)] focus-visible:outline-1 focus-visible:outline-ring${dragging ? ' is-dragging' : ''}`}
        onDoubleClick={() => resize(initial)}
        onKeyDown={(e) => {
          if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
            return
          }
          e.preventDefault()
          e.stopPropagation()
          resize(
            e.key === 'Home'
              ? initial
              : e.key === 'End'
                ? MAX_SPLIT_RATIO
                : ratio + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.1 : 0.02)
          )
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !container.current) {
            return
          }
          const rect = container.current.getBoundingClientRect()
          drag.current = { ratio, x: e.clientX, left: rect.left, width: rect.width - 1 }
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragging(true)
          e.preventDefault()
        }}
        onPointerMove={(e) => {
          if (!drag.current || !container.current) {
            return
          }
          const rect = container.current.getBoundingClientRect(),
            start = drag.current
          const next = getDraggedSplitRatio({
            startRatio: start.ratio,
            startPos: start.x,
            pos: e.clientX,
            startContainerPos: start.left,
            containerPos: rect.left,
            startAvailablePx: start.width,
            availablePx: rect.width - 1
          })
          if (next !== null) {
            setRatio(next)
          }
        }}
        onLostPointerCapture={() => {
          if (drag.current) {
            writeWorkbenchState(`split${id}`, ratio)
          }
          drag.current = null
          setDragging(false)
        }}
      >
        <div className="tab-group-split-grab" />
      </div>
      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden" style={{ flex: 1 - ratio }}>
        {right}
      </div>
    </div>
  )
}
