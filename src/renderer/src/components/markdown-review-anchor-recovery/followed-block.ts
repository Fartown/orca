import { placesBefore } from '../../../../shared/markdown-embed-blocks/block-keys'
import { blockLineDistance } from './markdown-review-anchor-document'

const linesOf = (content: string) =>
  content.split('\n').map((text) => ({ kind: '', text, isLive: false }))

function partsOf(blockKey: string): { tag: string; start: number; end: number; rest: string[] } {
  const [tag = '', lines = '', ...rest] = blockKey.split(':')
  const [start = 0, end = start] = lines.split('-').map(Number)
  return { tag, start, end, rest }
}

/** The key of a block of the preview, which has its lines in it, after the document changed around it. */
export function followBlockKey(before: string, after: string, blockKey: string): string {
  const { tag, start, end, rest } = partsOf(blockKey)
  const lines = linesOf(after)
  const from = placesBefore(linesOf(before), lines)
  const lineOf = (line: number): number => (line > 0 ? from.indexOf(line - 1) + 1 : 0)
  let first = lineOf(start)
  // One that is gone was after what is still above it.
  for (let above = start - 1; first === 0; above -= 1) {
    first = above > 0 ? lineOf(above) && lineOf(above) + 1 : 1
  }
  while (first > 1 && !lines[first - 1]?.text.trim()) {
    first -= 1
  }
  return [tag, `${first}-${Math.max(first, lineOf(end))}`, ...rest].join(':')
}

/** The block of the preview that is there now, where the one with the key was. */
export function nearestBlockKey(root: HTMLElement, blockKey: string): string | null {
  const { start, end } = partsOf(blockKey)
  let nearest: HTMLElement | undefined
  let distance = Infinity
  for (const block of root.querySelectorAll<HTMLElement>('[data-annotation-block-key]')) {
    const { sourceLine, sourceEndLine } = block.dataset
    const lines = { startLine: Number(sourceLine), endLine: Number(sourceEndLine), text: '' }
    const far = blockLineDistance(lines, start, end)
    if (far < distance || (far === distance && nearest?.contains(block))) {
      nearest = block
      distance = far
    }
  }
  return nearest?.dataset.annotationBlockKey ?? null
}
