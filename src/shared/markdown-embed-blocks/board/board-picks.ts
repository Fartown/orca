import type { BoardNodes } from './board-nodes'
import { drawnLines, NOT_DRAWN_HERE, TEXTS } from './board-text'
import { bodyOf, sectionTitledBy } from './board-titles'

/** What the reader picked: one thing, or several that belong together, the outermost first. */
export type BoardPick = readonly SVGGraphicsElement[]
/** A drawing on screen, with the nodes a whiteboard brought along. */
export type BoardScene = { root: SVGSVGElement; nodes: () => BoardNodes }

/** The ids Feishu gives whiteboard nodes, which its SVG export keeps on each node's group. */
const NODE_ID = /^[a-z]+\d+:\d+$/i
const CLOSED_SHAPES = 'rect, circle, ellipse, polygon, image, use'
const SHAPES = `${CLOSED_SHAPES}, path, polyline, line`
/** What covers this much of the drawing both ways is the board it is on, not something on it. */
const BACKDROP_SHARE = 0.9
const SLACK = 2

const isGraphics = (element: Element): element is SVGGraphicsElement =>
  element instanceof SVGGraphicsElement
const isNode = (element: Element): boolean => element.localName === 'g' && NODE_ID.test(element.id)
const nodesOf = (root: SVGSVGElement): SVGGraphicsElement[] =>
  Array.from(root.querySelectorAll('g[id]')).filter(isGraphics).filter(isNode)

function isBackdrop(element: Element, root: SVGSVGElement): boolean {
  const board = root.getBoundingClientRect()
  const box = element.getBoundingClientRect()
  return box.width >= board.width * BACKDROP_SHARE && box.height >= board.height * BACKDROP_SHARE
}

/** The next group outwards that reads as one thing: a node, or one with a shape of its own. */
function groupAround(from: Element, root: SVGSVGElement): SVGGraphicsElement | null {
  const readsAsOne =
    nodesOf(root).length > 0
      ? isNode
      : (group: Element): boolean =>
          group.localName === 'g' &&
          Array.from(group.children).some((child) => child.matches(SHAPES))
  let group: Element | null = from.parentElement
  while (group && group !== root && !readsAsOne(group)) {
    group = group.parentElement
  }
  return group instanceof SVGGraphicsElement && group !== root && !isBackdrop(group, root)
    ? group
    : null
}

/** The separate things of a drawing: its nodes, or every shape and text where nothing is numbered. */
function thingsOf(root: SVGSVGElement): SVGGraphicsElement[] {
  const nodes = nodesOf(root)
  return nodes.length > 0
    ? nodes
    : Array.from(root.querySelectorAll(`${SHAPES}, ${TEXTS}`))
        .filter(isGraphics)
        .filter((element) => !element.closest(NOT_DRAWN_HERE) && !sectionTitledBy(element))
}

const isInside = (inner: DOMRect, outer: DOMRect): boolean =>
  inner.left >= outer.left - SLACK &&
  inner.right <= outer.right + SLACK &&
  inner.top >= outer.top - SLACK &&
  inner.bottom <= outer.bottom + SLACK

const follows = (element: Element, other: Element): boolean =>
  Boolean(element.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING)

/** Whether things can lie on it: a line only passes by them. */
function holdsThings(element: Element): boolean {
  const shape = element.matches(SHAPES) ? element : element.querySelector(SHAPES)
  return shape !== null && (shape.matches(CLOSED_SHAPES) || getComputedStyle(shape).fill !== 'none')
}

/** Everything drawn on an element, such as the cards of a section or the words of a card. */
function thingsOn(element: SVGGraphicsElement, root: SVGSVGElement): SVGGraphicsElement[] {
  const box = bodyOf(element).getBoundingClientRect()
  return holdsThings(element)
    ? thingsOf(root).filter(
        (thing) => follows(element, thing) && isInside(bodyOf(thing).getBoundingClientRect(), box)
      )
    : []
}

/** The smallest shape under an element that it lies on. */
function shapeUnder(element: SVGGraphicsElement, root: SVGSVGElement): SVGGraphicsElement | null {
  const box = element.getBoundingClientRect()
  let nearest: SVGGraphicsElement | null = null
  let smallest = Infinity
  for (const thing of thingsOf(root)) {
    const around = bodyOf(thing).getBoundingClientRect()
    const area = around.width * around.height
    if (
      area < smallest &&
      follows(thing, element) &&
      !thing.contains(element) &&
      isInside(box, around) &&
      holdsThings(thing) &&
      !isBackdrop(thing, root)
    ) {
      nearest = thing
      smallest = area
    }
  }
  return nearest
}

/** A node with everything under it in the whiteboard's own tree, such as a branch of a mind map. */
function branchOf(id: string, { root, nodes }: BoardScene): SVGGraphicsElement[] {
  const ids = new Set([id])
  // A set takes what is added while it is walked, and nothing twice.
  for (const known of ids) {
    for (const [child, { parent }] of nodes()) {
      if (parent === known) {
        ids.add(child)
      }
    }
  }
  return Array.from(ids, (each) => root.getElementById(each)).filter(
    (node) => node instanceof SVGGraphicsElement
  )
}

/** The smallest group around a pick that has more in it, with the area it takes. */
function groupOf(
  pick: BoardPick,
  { root, nodes }: BoardScene
): { members: SVGGraphicsElement[]; area: number } | null {
  let nearest: { members: SVGGraphicsElement[]; area: number } | null = null
  for (const [id, { group }] of nodes()) {
    const place = group ? root.getElementById(id) : null
    const toScreen = place instanceof SVGGraphicsElement ? place.getScreenCTM() : null
    if (!group || !toScreen) {
      continue
    }
    const from = new DOMPoint(0, 0).matrixTransform(toScreen)
    const to = new DOMPoint(group.width, group.height).matrixTransform(toScreen)
    const box = new DOMRect(from.x, from.y, to.x - from.x, to.y - from.y)
    const area = Math.abs(box.width * box.height)
    const lies = (thing: SVGGraphicsElement): boolean =>
      thing !== place && isInside(bodyOf(thing).getBoundingClientRect(), box)
    if (area < (nearest?.area ?? Infinity) && pick.every(lies)) {
      const members = thingsOf(root).filter(lies)
      if (members.length > pick.length) {
        nearest = { members, area }
      }
    }
  }
  return nearest
}

/** What a click on `target` picks; null on the board itself. */
export function pickAt(target: Element, { root }: BoardScene): BoardPick | null {
  const section = sectionTitledBy(target)
  if (section) {
    return [section]
  }
  const drawn = target.closest(`${SHAPES}, ${TEXTS}`)
  if (!drawn || !isGraphics(drawn) || !root.contains(drawn) || isBackdrop(drawn, root)) {
    return null
  }
  return [groupAround(drawn, root) ?? drawn]
}

/** The next larger whole around a pick: its branch, its group, or the shape it lies on. */
export function pickAround(pick: BoardPick, scene: BoardScene): BoardPick | null {
  const [head] = pick
  const branch = branchOf(head.id, scene)
  if (branch.length > pick.length) {
    return branch
  }
  const parent = scene.nodes().get(head.id)?.parent
  const above = parent ? branchOf(parent, scene) : []
  if (above.length > 0) {
    return above
  }
  const around = groupAround(head, scene.root) ?? shapeUnder(head, scene.root)
  const group = groupOf(pick, scene)
  if (!group || !around) {
    return group?.members ?? (around && [around])
  }
  const { width, height } = bodyOf(around).getBoundingClientRect()
  return group.area < width * height ? group.members : [around]
}

/** A pick with everything drawn on it, in drawing order and each thing once. */
export function pickedThings(pick: BoardPick, root: SVGSVGElement): SVGGraphicsElement[] {
  const picked = new Set(pick.flatMap((element) => [element, ...thingsOn(element, root)]))
  const things = Array.from(picked)
  return things
    .filter((thing) => !things.some((other) => other !== thing && other.contains(thing)))
    .sort((a, b) => (follows(a, b) ? -1 : 1))
}

/** What a pick says, in the whiteboard's own words where the drawing carries them. */
export function pickedText(pick: BoardPick, { root, nodes }: BoardScene): string {
  return pickedThings(pick, root)
    .flatMap((thing) => {
      const written = [thing, ...thing.querySelectorAll('g[id]')].flatMap(
        ({ id }) => nodes().get(id)?.text || []
      )
      return written.length > 0 ? written : drawnLines(thing)
    })
    .join('\n')
}
