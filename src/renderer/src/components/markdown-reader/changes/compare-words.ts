import type { Element, ElementContent } from 'hast'
import { diffArrays } from 'diff'

/** With fewer of the same words than this, one was not made from the other. */
const ALIKE = 0.4
/** Beyond this the blocks of a change are not paired: it was written anew. */
const MAX_PAIRS = 40_000

export const hasClass = ({ properties: { className } }: Element, name: string): boolean =>
  Array.isArray(className) && className.includes(name)

const words = new Intl.Segmenter('zh', { granularity: 'word' })
const wordsIn = (text: string): string[] =>
  Array.from(words.segment(text), ({ segment }) => segment)

export const isMath = (node: Element): boolean =>
  hasClass(node, 'math-inline') || hasClass(node, 'math-display')
/** The words of a node in order; half of a formula is not one. */
export function wordsOf(node: ElementContent): string[] {
  if (node.type === 'text') {
    return wordsIn(node.value)
  }
  if (node.type !== 'element') {
    return []
  }
  const inside = node.children.flatMap(wordsOf)
  return isMath(node) ? [inside.join('')] : inside
}

/** Same for two nodes that show the same. */
export function signature(node: ElementContent): string {
  if (node.type === 'text') {
    return node.value
  }
  if (node.type !== 'element') {
    return ''
  }
  const { id: _id, ...properties } = node.properties
  return `<${node.tagName}${JSON.stringify(properties)}>${node.children.map(signature).join('')}</>`
}

function wordCounts(node: Element): { counts: Map<string, number>; total: number } {
  const counts = new Map<string, number>()
  let total = 0
  for (const word of wordsOf(node)) {
    // Any two paragraphs have the same punctuation.
    if (/[\p{L}\p{N}]/u.test(word)) {
      counts.set(word, (counts.get(word) ?? 0) + word.length)
      total += word.length
    }
  }
  return { counts, total }
}

/** Which old block became which new one: in the same order, with the most words kept in all. */
export function pairUp(before: readonly Element[], after: readonly Element[]): [number, number][] {
  if (before.length * after.length > MAX_PAIRS) {
    return []
  }
  const olds = before.map(wordCounts)
  const news = after.map(wordCounts)
  const scores = Array.from({ length: olds.length + 1 }, () => new Float64Array(news.length + 1))
  for (let i = olds.length - 1; i >= 0; i -= 1) {
    for (let j = news.length - 1; j >= 0; j -= 1) {
      let same = 0
      if (before[i]!.tagName === after[j]!.tagName) {
        for (const [word, count] of olds[i]!.counts) {
          same += Math.min(count, news[j]!.counts.get(word) ?? 0)
        }
      }
      const alike = same > 0 ? (2 * same) / (olds[i]!.total + news[j]!.total) : 0
      scores[i]![j] = Math.max(
        scores[i + 1]![j]!,
        scores[i]![j + 1]!,
        alike >= ALIKE ? alike + scores[i + 1]![j + 1]! : 0
      )
    }
  }
  const pairs: [number, number][] = []
  let i = 0
  let j = 0
  while (i < olds.length && j < news.length) {
    if (scores[i]![j] === scores[i + 1]![j]) {
      i += 1
    } else if (scores[i]![j] === scores[i]![j + 1]) {
      j += 1
    } else {
      pairs.push([i, j])
      i += 1
      j += 1
    }
  }
  return pairs
}

type Edit = { from: number; to: number; old: string }

/** Where in the new text something else is than before, in characters. */
export function editsOf(before: readonly string[], after: readonly string[]): Edit[] {
  const edits: Edit[] = []
  let at = 0
  let open: Edit | null = null
  for (const part of diffArrays([...before], [...after])) {
    const text = part.value.join('')
    if (!part.added && !part.removed) {
      open = null
      at += text.length
      continue
    }
    if (!open) {
      open = { from: at, to: at, old: '' }
      edits.push(open)
    }
    if (part.removed) {
      open.old += text
    } else {
      at += text.length
      open.to = at
    }
  }
  return edits
}
