/** Node id to the text written in it. */
export type BoardNodeTexts = ReadonlyMap<string, string>

/** Where an SVG exported from a Feishu whiteboard keeps the board's native nodes, as JSON. */
const NODES_METADATA = /<metadata\b[^>]*\bid=(["'])feishu-whiteboard\1[^>]*>[\s\S]*?<\/metadata>/

const fieldOf = (value: unknown, name: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

function nodeText(node: unknown): string {
  const captions = fieldOf(fieldOf(fieldOf(node, 'connector'), 'captions'), 'data')
  return [fieldOf(node, 'text'), ...listOf(captions)]
    .map((part) => fieldOf(part, 'text'))
    .filter((text): text is string => typeof text === 'string' && text.trim() !== '')
    .join('\n')
}

export function readBoardNodeTexts(markup: string): BoardNodeTexts {
  const metadata = NODES_METADATA.exec(markup)?.[0]
  if (!metadata) {
    return new Map()
  }
  try {
    const parsed = new DOMParser().parseFromString(metadata, 'text/xml')
    const board: unknown = JSON.parse(parsed.documentElement.textContent ?? '')
    const nodes = [board, fieldOf(board, 'nodes'), fieldOf(fieldOf(board, 'data'), 'nodes')]
    return new Map(
      nodes.flatMap(listOf).flatMap((node) => {
        const id = fieldOf(node, 'id')
        const text = nodeText(node)
        return typeof id === 'string' && text ? [[id, text]] : []
      })
    )
  } catch {
    // Written by another tool or cut short: the drawing's own text is used instead.
    return new Map()
  }
}
