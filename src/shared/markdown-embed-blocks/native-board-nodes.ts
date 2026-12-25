import { decodeHtmlEntities } from '../text/html-entities'

/** Where an SVG exported from a Feishu whiteboard keeps the board's native nodes, as JSON. */
const NODES_METADATA =
  /<metadata\b(?=[^>]*\sid=(["'])feishu-whiteboard\1)[^>]*>([\s\S]*?)<\/metadata>/
const CDATA = /^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/

/** One thing in what another program wrote; undefined where it is not written as expected. */
export const boardValueAt = (value: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>(
    (from, name) =>
      typeof from === 'object' && from !== null ? Reflect.get(from, name) : undefined,
    value
  )

/** The nodes of the whiteboard a drawing was made from: null for any other, none when they cannot be read. */
export function readNativeBoardNodes(svg: string): unknown[] | null {
  const written = NODES_METADATA.exec(svg)?.[2]
  if (written === undefined) {
    return null
  }
  try {
    const board: unknown = JSON.parse(CDATA.exec(written)?.[1] ?? decodeHtmlEntities(written))
    return (
      [board, boardValueAt(board, 'nodes'), boardValueAt(board, 'data', 'nodes')].find(
        Array.isArray
      ) ?? []
    )
  } catch {
    return []
  }
}

/** Feishu takes what it does not know in a drawing for a picture, and shows one more. */
export const withoutNativeBoardNodes = (svg: string): string => svg.replace(NODES_METADATA, '')
