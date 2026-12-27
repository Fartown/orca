import {
  findTextMatchRanges,
  isTextSearchQueryTooLarge,
  type TextMatchOptions
} from '../../../../shared/text-search/text-match-ranges'

// Paint CSS Highlight Ranges without splitting React-owned text nodes, which would leave stale child pointers and cause commit-time NotFoundError.

type HighlightApi = {
  registry: HighlightRegistry
  create: (ranges: readonly Range[]) => Highlight
}

// Without CSS Highlight support, skip painting but retain range-based match counting/navigation.
function getHighlightApi(): HighlightApi | null {
  if (
    typeof Highlight !== 'function' ||
    typeof CSS === 'undefined' ||
    !('highlights' in CSS) ||
    !CSS.highlights
  ) {
    return null
  }
  return {
    registry: CSS.highlights,
    // Add ranges individually: spreading 100k+ into the Highlight constructor overflows V8’s argument stack.
    create: (ranges) => {
      const highlight = new Highlight()
      for (const range of ranges) {
        highlight.add(range)
      }
      return highlight
    }
  }
}

declare const domTextSearchInstanceBrand: unique symbol

/** Per-surface identity for the highlight maps; only compared by reference. */
export type DomTextSearchInstance = {
  readonly [domTextSearchInstanceBrand]?: never
}

export type DomTextSearchHighlightNames = {
  readonly match: string
  readonly active: string
}

export type DomTextSearchHighlights = {
  setMatches: (instance: DomTextSearchInstance, ranges: readonly Range[]) => void
  setActive: (instance: DomTextSearchInstance, range: Range | undefined) => void
  clear: (instance: DomTextSearchInstance) => void
}

// Avoid variadic range collection too; large-document unions can exceed 100k arguments.
function paintUnion(api: HighlightApi, name: string, ranges: Iterable<Range>): void {
  const union: Range[] = []
  for (const range of ranges) {
    union.push(range)
  }
  if (union.length > 0) {
    api.registry.set(name, api.create(union))
  } else {
    api.registry.delete(name)
  }
}

function* flatten(groups: Iterable<readonly Range[]>): Iterable<Range> {
  for (const group of groups) {
    yield* group
  }
}

/** CSS highlights are document-global; union per-instance ranges so split/floating searches cannot clobber another surface’s results. */
export function createDomTextSearchHighlights(
  names: DomTextSearchHighlightNames
): DomTextSearchHighlights {
  const matchesByInstance = new Map<DomTextSearchInstance, readonly Range[]>()
  const activeByInstance = new Map<DomTextSearchInstance, Range>()
  const paintMatches = (api: HighlightApi): void =>
    paintUnion(api, names.match, flatten(matchesByInstance.values()))
  const paintActive = (api: HighlightApi): void =>
    paintUnion(api, names.active, activeByInstance.values())
  return {
    setMatches: (instance, ranges) => {
      matchesByInstance.set(instance, ranges)
      activeByInstance.delete(instance)
      const api = getHighlightApi()
      if (api) {
        paintMatches(api)
        paintActive(api)
      }
    },
    setActive: (instance, range) => {
      if (range) {
        activeByInstance.set(instance, range)
      } else {
        activeByInstance.delete(instance)
      }
      // Update active range alone; rebuilding 100k matches on every Next/Prev is unnecessary.
      const api = getHighlightApi()
      if (api) {
        paintActive(api)
      }
    },
    clear: (instance) => {
      matchesByInstance.delete(instance)
      activeByInstance.delete(instance)
      const api = getHighlightApi()
      if (api) {
        paintMatches(api)
        paintActive(api)
      }
    }
  }
}

export type DomTextSearchScope = {
  /** Text under an element this rejects is never searched. */
  rejectElement?: (element: HTMLElement) => boolean
  /** Also the words of drawings; what `rejectElement` is asked for is the element that one is in. */
  withDrawings?: boolean
  /**
   * Selector for elements that are a line of their own: in each, the words match as one string through
   * links and bold text, and a line break counts as a space.
   */
  blockSelector?: string
  /** Selector for elements whose text matches as one string (e.g. highlighted code split into spans). */
  joinedTextSelector?: string
  matchOptions?: TextMatchOptions
  /** Move previous ranges rather than allocating: live Ranges slow DOM writes until collection, which per-frame search outpaces. */
  reuse?: Range[]
}

function appendTextSearchRanges(
  nodes: Text[],
  query: string,
  ranges: Range[],
  { matchOptions, reuse, blockSelector }: DomTextSearchScope
): void {
  const joined = nodes.map((node) => node.data).join('')
  const text = blockSelector ? joined.replace(/\s/g, ' ') : joined
  if (!text.trim()) {
    return
  }
  let nodeIndex = 0
  let offset = 0
  for (const { start, end } of findTextMatchRanges(text, query, matchOptions)) {
    while (nodeIndex < nodes.length - 1 && offset + nodes[nodeIndex].length <= start) {
      offset += nodes[nodeIndex++].length
    }
    const range = reuse?.pop() ?? document.createRange()
    range.setStart(nodes[nodeIndex], start - offset)
    while (nodeIndex < nodes.length - 1 && offset + nodes[nodeIndex].length < end) {
      offset += nodes[nodeIndex++].length
    }
    range.setEnd(nodes[nodeIndex], end - offset)
    ranges.push(range)
  }
}

/** The words in a drawing are in SVG, beside its styles and what is said of it, and maybe in a shadow tree. */
function htmlAround(parent: Element | null): Element | null {
  if (!(parent instanceof SVGElement) || parent.matches('style,title,desc')) {
    return parent
  }
  const root = parent.getRootNode()
  return parent.closest('svg')?.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
}

type TextFilter = (node: Node) => number

function textWalker(root: Node, acceptNode: TextFilter): () => Node | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode })
  return () => walker.nextNode()
}

/** Also goes into the shadow trees that drawings are in, each at its place. */
function drawnTextWalker(root: Node, acceptText: TextFilter): () => Node | null {
  const shown = NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
  const acceptNode = (node: Node): number => {
    if (!(node instanceof Element)) {
      return acceptText(node)
    }
    return node.shadowRoot ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
  }
  const walkers = [document.createTreeWalker(root, shown, { acceptNode })]
  return () => {
    for (let walker = walkers.at(-1); walker; walker = walkers.at(-1)) {
      const node = walker.nextNode()
      if (node instanceof Element && node.shadowRoot) {
        walkers.push(document.createTreeWalker(node.shadowRoot, shown, { acceptNode }))
      } else if (node) {
        return node
      } else {
        walkers.pop()
      }
    }
    return null
  }
}

export function findDomTextSearchRanges(
  root: HTMLElement,
  query: string,
  scope: DomTextSearchScope = {}
): Range[] {
  const ranges: Range[] = []
  if (!query || isTextSearchQueryTooLarge(query)) {
    return ranges
  }
  const { rejectElement, joinedTextSelector, blockSelector, withDrawings } = scope
  const words = blockSelector ? query.replace(/\s/g, ' ') : query
  const nextText = (withDrawings ? drawnTextWalker : textWalker)(root, (node) => {
    const parent = node.parentElement
    const element = withDrawings ? htmlAround(parent) : parent
    if (!(element instanceof HTMLElement) || rejectElement?.(element)) {
      return NodeFilter.FILTER_REJECT
    }
    if (
      !node.textContent?.trim() &&
      !blockSelector &&
      !(joinedTextSelector && element.closest(joinedTextSelector))
    ) {
      return NodeFilter.FILTER_REJECT
    }
    return NodeFilter.FILTER_ACCEPT
  })

  let currentNode = nextText()
  while (currentNode) {
    if (!(currentNode instanceof Text)) {
      currentNode = nextText()
      continue
    }
    let joined = joinedTextSelector ? currentNode.parentElement?.closest(joinedTextSelector) : null
    while (joined && joinedTextSelector) {
      const outer = joined.parentElement?.closest(joinedTextSelector)
      if (!outer || !root.contains(outer)) {
        break
      }
      joined = outer
    }
    const nodes = [currentNode]
    let next = nextText()
    const block = blockSelector ? currentNode.parentElement?.closest(blockSelector) : null
    while (
      next instanceof Text &&
      (blockSelector
        ? next.parentElement?.closest(blockSelector) === block
        : joined?.contains(next))
    ) {
      nodes.push(next)
      next = nextText()
    }
    appendTextSearchRanges(nodes, words, ranges, scope)
    currentNode = next
  }
  return ranges
}
