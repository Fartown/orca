import { useLayoutEffect, type RefObject } from 'react'
import { holdPageGrounds } from './page-ground'

const movesWhole = new WeakSet<Element>()

function moveWholeIn(parent: Element): void {
  if (movesWhole.has(parent)) {
    return
  }
  movesWhole.add(parent)
  const insert = parent.insertBefore.bind(parent)
  parent.insertBefore = (node, next) => {
    if (!node.isConnected || !parent.isConnected) {
      return insert(node, next)
    }
    if (node instanceof Element) {
      holdPageGrounds(node)
    }
    parent.moveBefore(node, next)
    return node
  }
  parent.appendChild = (node) => parent.insertBefore(node, null)
}

/**
 * React takes blocks that trade places out of the document and puts them in again, which starts a
 * page over and ends full screen. Around the block at `ref` they stay in it while they move.
 */
export function useWholeMoves(ref: RefObject<Element | null>): void {
  useLayoutEffect(() => {
    const root = ref.current?.closest('.markdown-body')
    if (!root || !('moveBefore' in root)) {
      return
    }
    for (let parent = ref.current?.parentElement; parent; parent = parent.parentElement) {
      moveWholeIn(parent)
      if (parent === root) {
        return
      }
    }
  }, [ref])
}
