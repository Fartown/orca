import {
  buildVisibleTextMap,
  type TextPoint,
  type VisibleTextMap
} from '../../markdown-review-anchor-recovery/visible-text-map'
import {
  SHARE_COMMENT_BLOCK_SELECTOR,
  SHARE_COMMENT_CHROME_ATTRIBUTE,
  SHARE_COMMENT_QUOTE_ATTRIBUTE
} from './share-comment-blocks'

export type ShareCommentTextMap = VisibleTextMap

export function buildShareCommentTextMap(block: HTMLElement): ShareCommentTextMap {
  if (block.hasAttribute(SHARE_COMMENT_QUOTE_ATTRIBUTE)) {
    return { text: '', points: [] }
  }
  return buildVisibleTextMap(
    block,
    (child) =>
      child.hasAttribute(SHARE_COMMENT_CHROME_ATTRIBUTE) ||
      child.matches(SHARE_COMMENT_BLOCK_SELECTOR)
  )
}

function compareToPoint(container: Node, offset: number, point: TextPoint): number {
  const range = document.createRange()
  range.setStart(container, offset)
  return range.comparePoint(point.node, point.offset)
}

/** Index of the first character at or after a DOM position: where a selection starting there begins. */
export function shareCommentTextStart(
  map: ShareCommentTextMap,
  container: Node,
  offset: number
): number {
  const index = map.points.findIndex(
    (point) => point !== null && compareToPoint(container, offset, point) >= 0
  )
  return index === -1 ? map.text.length : index
}

/** One past the last character before a DOM position: where a selection ending there ends. */
export function shareCommentTextEnd(
  map: ShareCommentTextMap,
  container: Node,
  offset: number
): number {
  for (let index = map.points.length - 1; index >= 0; index -= 1) {
    const point = map.points[index]
    if (point && compareToPoint(container, offset, point) < 0) {
      return index + 1
    }
  }
  return 0
}

/** The DOM range covering characters [start, end); null when they are only separators. */
export function shareCommentTextRange(
  map: ShareCommentTextMap,
  start: number,
  end: number
): Range | null {
  let first: TextPoint | null = null
  let last: TextPoint | null = null
  for (let index = start; index < end; index += 1) {
    const point = map.points[index]
    if (point) {
      first ??= point
      last = point
    }
  }
  if (!first || !last) {
    return null
  }
  const range = document.createRange()
  range.setStart(first.node, first.offset)
  range.setEnd(last.node, last.offset + 1)
  return range
}

/** The DOM position of character `index`, for working out which source line it is on. */
export function shareCommentTextPoint(map: ShareCommentTextMap, index: number): TextPoint | null {
  for (let at = index; at >= 0; at -= 1) {
    const point = map.points[at]
    if (point) {
      return point
    }
  }
  return null
}
