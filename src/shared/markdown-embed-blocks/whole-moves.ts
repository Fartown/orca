const movesWhole = new WeakSet<Element>()

function moveWholeIn(parent: Element, onMove?: (moved: Element) => void): void {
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
      onMove?.(node)
    }
    parent.moveBefore(node, next)
    return node
  }
  parent.appendChild = (node) => parent.insertBefore(node, null)
}

/**
 * React takes blocks that trade places out of the document and puts them in again, which starts a
 * page over and ends full screen. In everything from `element` up to `root` they stay in it while
 * they move, in a browser that can do that.
 */
export function moveWholeAround(
  element: Element,
  root: Element,
  onMove?: (moved: Element) => void
): void {
  if (!('moveBefore' in root)) {
    return
  }
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    moveWholeIn(parent, onMove)
    if (parent === root) {
      return
    }
  }
}
