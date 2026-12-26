import type React from 'react'
import { useRef } from 'react'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import {
  pickAround,
  pickAt,
  pickedThings,
  type BoardPick,
  type BoardScene
} from '../../../../shared/markdown-embed-blocks/board/board-picks'
import type { BoardView } from '../../../../shared/markdown-embed-blocks/board/board-view'
import { webAddress } from '../../../../shared/markdown-embed-blocks/web-address'

function openDrawingLink(link: Element): void {
  const address = link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? ''
  const web = address.startsWith('#') ? null : webAddress(address, document.baseURI)
  const target = web ?? (/^mailto:/i.test(address) ? address : null)
  if (target) {
    openAppHttpLink(target)
  }
}

/** What is pressed inside a drawing, which has a tree of its own. */
function pressed(event: React.MouseEvent): Element | null {
  const target = event.nativeEvent.composedPath()[0]
  return target instanceof Element ? target : null
}

/** What presses on a drawing do: open a link, or the board, and pick things on the open board. */
export function useBoardClicks({
  drawn,
  filling,
  picked,
  onPick,
  onOpen,
  onBlank,
  isDiagram,
  onModifierClick
}: {
  drawn: (BoardScene & { view: BoardView }) | null
  filling: boolean
  picked: BoardPick | null
  onPick: (pick: BoardPick | null) => void
  onOpen: () => void
  /** A press beside all that is drawn, with nothing picked. */
  onBlank: () => void
  /** There a double click enlarges it. */
  isDiagram: boolean
  /** Handles a modified click in the document; true when it did, so the board stays where it is. */
  onModifierClick?: (event: React.MouseEvent<HTMLDivElement>) => boolean
}): Pick<React.DOMAttributes<HTMLDivElement>, 'onClick' | 'onContextMenu'> {
  const pickedBefore = useRef<BoardPick | null>(null)
  const pick = (next: BoardPick | null, before: BoardPick | null): void => {
    pickedBefore.current = before
    onPick(next)
  }
  return {
    onClick: (event) => {
      const target = pressed(event)
      if (!drawn || !target || drawn.view.wasDragged()) {
        return
      }
      const link = target.closest('a')
      if (link) {
        event.preventDefault()
        openDrawingLink(link)
      } else if (!filling) {
        if (!onModifierClick?.(event)) {
          onOpen()
        }
      } else if (event.detail > 1 && picked && !isDiagram) {
        // Another double click goes on outwards from where the last one got.
        const before = pickedBefore.current ?? []
        const goesOn = pickedThings(before, drawn.root).some((thing) => thing.contains(picked[0]))
        const from = goesOn ? before : picked
        const wider = pickAround(from, drawn) ?? from
        pick(wider, wider)
      } else {
        const next = pickAt(target, drawn)
        if (next || picked) {
          pick(next, picked)
        } else if (target === event.currentTarget) {
          onBlank()
        }
      }
    },
    onContextMenu: (event) => {
      const target = pressed(event)
      if (drawn && target && filling) {
        event.preventDefault()
        pick(pickAt(target, drawn), picked)
      }
    }
  }
}
