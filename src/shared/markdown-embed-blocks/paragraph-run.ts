import type { Paragraph, PhrasingContent } from 'mdast'

export const isBlankRun = (nodes: readonly PhrasingContent[]): boolean =>
  nodes.every((node) => node.type === 'break' || (node.type === 'text' && !node.value.trim()))

/** The text beside a block that stood in its paragraph, as a paragraph of its own if it says anything. */
export function paragraphOf(run: PhrasingContent[]): Paragraph[] {
  if (isBlankRun(run)) {
    return []
  }
  const [first, last] = [run[0], run.at(-1)]
  if (first.type === 'text') {
    first.value = first.value.replace(/^[ \t\r\n]+/, '')
  }
  if (last?.type === 'text') {
    last.value = last.value.trimEnd()
  }
  const position =
    first.position && last?.position
      ? { start: first.position.start, end: last.position.end }
      : undefined
  return [{ type: 'paragraph', children: run, position }]
}
