import type { PanZoomSize } from '../../document-preview/pan-zoom-view'

/** What a whiteboard says about one of its nodes: the text in it, and the node it belongs to. */
export type BoardNode = {
  text: string
  parent: string | null
  /** How large a group is. Nothing names its members: they are what lies in it. */
  group?: PanZoomSize
}
export type BoardNodes = ReadonlyMap<string, BoardNode>

/** Where an SVG exported from a Feishu whiteboard keeps the board's native nodes, as JSON. */
const NODES_METADATA = /<metadata\b[^>]*\bid=(["'])feishu-whiteboard\1[^>]*>[\s\S]*?<\/metadata>/

function at(value: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (from, name) => (typeof from === 'object' && from !== null ? Reflect.get(from, name) : null),
    value
  )
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const wordsOf = (value: unknown): string[] =>
  typeof value === 'string' && value.trim() !== '' ? [value] : []

function readNode(node: unknown): [string, BoardNode][] {
  const id = at(node, 'id')
  if (typeof id !== 'string') {
    return []
  }
  const captions = listOf(at(node, 'connector', 'captions', 'data'))
  const text = [at(node, 'text', 'text'), at(node, 'section', 'title')]
    .concat(captions.map((caption) => at(caption, 'text')))
    .flatMap(wordsOf)
    .join('\n')
  const parent = at(node, 'parent_id') ?? at(node, 'mind_map', 'parent_id')
  const [width, height] = [Number(at(node, 'width')), Number(at(node, 'height'))]
  const group = at(node, 'type') === 'group' && width > 0 && height > 0 && { width, height }
  return [
    [
      id,
      {
        text,
        parent: typeof parent === 'string' && parent !== '' ? parent : null,
        ...(group ? { group } : {})
      }
    ]
  ]
}

/** The nodes an exported whiteboard brought along; none for any other drawing. */
export function readBoardNodes(markup: string): BoardNodes {
  const metadata = NODES_METADATA.exec(markup)?.[0]
  if (!metadata) {
    return new Map()
  }
  try {
    const parsed = new DOMParser().parseFromString(metadata, 'text/xml')
    const board: unknown = JSON.parse(parsed.documentElement.textContent ?? '')
    return new Map(
      [board, at(board, 'nodes'), at(board, 'data', 'nodes')].flatMap(listOf).flatMap(readNode)
    )
  } catch {
    // Written by another tool or cut short: the drawing itself still says enough.
    return new Map()
  }
}

/** The same, read when first asked for: most drawings are only looked at. */
export function lazyBoardNodes(markup: string): () => BoardNodes {
  let nodes: BoardNodes | undefined
  return () => (nodes ??= readBoardNodes(markup))
}
