import type { Element, ElementContent, Root, RootContent } from 'hast'
import { diffArrays } from 'diff'
import { editsOf, hasClass, isMath, pairUp, signature, wordsOf } from './compare-words'

/** Not text of its own: these hold other blocks, each of which is compared by itself. */
const BLOCKS =
  /^(?:p|h[1-6]|[uo]l|li|table|t(?:head|body|foot|r|d|h)|blockquote|pre|div|section|details|summary|figure|figcaption|d[ltd]|hr)$/
/** Only a list or a table can hold them, so they cannot be put into a box. */
const ITEMS = /^(?:li|t[rdh]|d[td])$/
const MARKS = { added: 'orca-added', removed: 'orca-removed' } as const
type Mark = keyof typeof MARKS

export type ComparedDocument = {
  /** The text as it is now, with what was taken out of it at its place. */
  tree: Root
  /** The text as it is now, with only the places marked; they have the same numbers. */
  marked: Root
  /** Blocks in which something is different; each is in a `data-orca-change`. */
  changes: number
  added: number
  removed: number
  /** Nothing but the places is known. */
  isTooLong?: true
}

const element = (
  tagName: string,
  properties: Element['properties'],
  children: ElementContent[]
): Element => ({ type: 'element', tagName, properties, children })

const withClass = (node: Element, name: string, more: Element['properties'] = {}): Element => ({
  ...node,
  properties: {
    ...node.properties,
    ...more,
    className: [
      ...(Array.isArray(node.properties.className) ? node.properties.className : []),
      name
    ]
  }
})

/** Drawn as a whole: nothing can be written into it. */
const isWhole = (node: Element): boolean =>
  node.tagName === 'pre' ||
  (Array.isArray(node.properties.className) &&
    node.properties.className.some((name) => String(name).startsWith('language-')))

/** Code, a table, a drawing or a picture, which is not written in the color of additions. */
const hasOwnColors = ({ tagName, children }: Element): boolean =>
  tagName === 'pre' ||
  tagName === 'table' ||
  (tagName === 'p' && children.some((child) => child.type === 'element' && child.tagName === 'img'))

export function createDocumentComparison(
  removedProperties: Element['properties'],
  noteOnRemoved?: (count: number) => string
) {
  /** What a block of the merged text is in the document as it is now. */
  const current = new WeakMap<Element, Element>()
  const added = (children: ElementContent[]): Element =>
    element('ins', { className: [MARKS.added] }, children)
  const removed = (value: string): Element =>
    element('del', { className: [MARKS.removed], ...removedProperties }, [{ type: 'text', value }])
  const mark = (node: Element, kind: Mark): Element => {
    const more = kind === 'removed' ? removedProperties : {}
    return ITEMS.test(node.tagName)
      ? withClass(node, MARKS[kind], more)
      : element(
          'div',
          { className: [MARKS[kind], ...(hasOwnColors(node) ? ['orca-own-colors'] : [])], ...more },
          [node]
        )
  }

  /** One text before and after: what went is put back at its place, crossed out. */
  const mergeText = (before: Element, after: Element): Element => {
    const edits = editsOf(wordsOf(before), wordsOf(after))
    let offset = 0
    let next = 0
    const pass = (
      length: number,
      piece: (from: number, to: number) => ElementContent
    ): ElementContent[] => {
      const start = offset
      const end = start + length
      offset = end
      const parts: ElementContent[] = []
      let at = start
      while (next < edits.length && edits[next]!.from < end) {
        const { from, to, old } = edits[next]!
        if (from > at) {
          parts.push(piece(at - start, from - start))
          at = from
        }
        // Not again in the second piece of the same edit.
        if (from >= start && old) {
          parts.push(removed(old))
        }
        const until = Math.min(to, end)
        if (until > at) {
          parts.push(added([piece(at - start, until - start)]))
          at = until
        }
        if (to > end) {
          break
        }
        next += 1
      }
      if (at < end) {
        parts.push(piece(at - start, length))
      }
      return parts
    }
    const visit = (node: ElementContent): ElementContent[] => {
      if (node.type === 'text') {
        const { value } = node
        return pass(value.length, (from, to) => ({ type: 'text', value: value.slice(from, to) }))
      }
      if (node.type !== 'element') {
        return [node]
      }
      return isMath(node)
        ? pass(wordsOf(node).join('').length, () => node)
        : [{ ...node, children: node.children.flatMap(visit) }]
    }
    const children = after.children.flatMap(visit)
    return {
      ...after,
      children: [...children, ...edits.slice(next).map(({ old }) => removed(old))]
    }
  }

  const isBlock = (node: ElementContent): node is Element =>
    node.type === 'element' && BLOCKS.test(node.tagName)

  /** The blocks in a node; words between them, like the first line of a list item, are one too. */
  const partsOf = ({ children }: Element): Element[] => {
    const parts: Element[] = []
    let loose: ElementContent[] = []
    const flush = (): void => {
      if (loose.some((node) => node.type !== 'text' || node.value.trim())) {
        parts.push(element('span', {}, loose))
      }
      loose = []
    }
    for (const child of children) {
      if (isBlock(child)) {
        flush()
        parts.push(child)
      } else {
        loose.push(child)
      }
    }
    flush()
    return parts
  }

  const mergeNode = (before: Element, after: Element): Element[] => {
    if (isWhole(after)) {
      return [mark(before, 'removed'), mark(after, 'added')]
    }
    if (!after.children.some(isBlock)) {
      return [mergeText(before, after)]
    }
    const olds = partsOf(before)
    const parts = partsOf(after)
    // The cells of a row go by their place, whatever is in them.
    const children =
      after.tagName === 'tr' && olds.length === parts.length
        ? parts.map((part, index) => mergeText(olds[index]!, part))
        : mergeBlocks(olds, parts)
    return [{ ...after, children }]
  }

  const as = (node: Element, now: Element): Element => {
    current.set(node, now)
    return node
  }

  const mergeRewritten = (before: readonly Element[], after: readonly Element[]): Element[] => {
    const merged: Element[] = []
    let oldNext = 0
    let next = 0
    const skipTo = (oldEnd: number, end: number): void => {
      merged.push(
        ...before.slice(oldNext, oldEnd).map((node) => mark(node, 'removed')),
        ...after.slice(next, end).map((node) => as(mark(node, 'added'), node))
      )
    }
    for (const [oldIndex, index] of pairUp(before, after)) {
      skipTo(oldIndex, index)
      const nodes = mergeNode(before[oldIndex]!, after[index]!)
      as(nodes.at(-1)!, after[index]!)
      merged.push(...nodes)
      oldNext = oldIndex + 1
      next = index + 1
    }
    skipTo(before.length, after.length)
    return merged
  }

  type Hunk = { same: Element[] } | { before: Element[]; after: Element[] }
  const hunksOf = (before: readonly Element[], after: readonly Element[]): Hunk[] => {
    const hunks: Hunk[] = []
    let oldAt = 0
    let at = 0
    for (const part of diffArrays(before.map(signature), after.map(signature))) {
      const count = part.value.length
      const last = hunks.at(-1)
      if (!part.added && !part.removed) {
        hunks.push({ same: after.slice(at, at + count) })
        oldAt += count
        at += count
        continue
      }
      const open = last && 'before' in last ? last : { before: [], after: [] }
      if (open !== last) {
        hunks.push(open)
      }
      if (part.removed) {
        open.before.push(...before.slice(oldAt, oldAt + count))
        oldAt += count
      } else {
        open.after.push(...after.slice(at, at + count))
        at += count
      }
    }
    return hunks
  }
  function mergeBlocks(before: readonly Element[], after: readonly Element[]): Element[] {
    return hunksOf(before, after).flatMap((hunk) =>
      'same' in hunk ? hunk.same : mergeRewritten(hunk.before, hunk.after)
    )
  }

  /** What was there has no place in the document now: no line, and no anchor. */
  const forget = (node: ElementContent): ElementContent => {
    if (node.type !== 'element') {
      return node
    }
    const { id: _id, ...properties } = node.properties
    return {
      type: 'element',
      tagName: node.tagName,
      properties,
      children: node.children.map(forget)
    }
  }
  const elementsOf = ({ children }: Root): Element[] =>
    children.filter((node: RootContent) => node.type === 'element')

  return (before: Root, after: Root): ComparedDocument => {
    let changes = 0
    const marked: Element[] = []
    const olds = elementsOf(before)
      .map(forget)
      .filter((node) => node.type === 'element')
    const children = hunksOf(olds, elementsOf(after)).flatMap((hunk): Element[] => {
      if ('same' in hunk) {
        marked.push(...hunk.same)
        return hunk.same
      }
      // One for each block, so that they can be gone through; what went belongs to what follows it.
      const groups: Element[][] = [[]]
      for (const node of mergeRewritten(hunk.before, hunk.after)) {
        if (groups.at(-1)!.some((one) => !hasClass(one, MARKS.removed))) {
          if (hasClass(node, MARKS.removed) && !hunk.after.length) {
            groups.at(-1)!.push(node)
            continue
          }
          groups.push([])
        }
        groups.at(-1)!.push(node)
      }
      const last = groups.at(-1)!
      if (groups.length > 1 && last.every((node) => hasClass(node, MARKS.removed))) {
        groups.pop()
        groups.at(-1)!.push(...last)
      }
      return groups.flatMap((nodes) => {
        const change = { className: ['orca-change'], dataOrcaChange: String(changes) }
        changes += 1
        const inChange = (inside: Element[]): Element => element('div', change, inside)
        const now = nodes.flatMap((node) => current.get(node) ?? [])
        const note = now.length === 0 && noteOnRemoved?.(nodes.length)
        marked.push(
          inChange(
            note
              ? [
                  element('p', { ...removedProperties, className: ['orca-change-note'] }, [
                    { type: 'text', value: note }
                  ])
                ]
              : now
          )
        )
        return [inChange(nodes)]
      })
    })
    const count = (nodes: readonly ElementContent[], name: string): number =>
      nodes.reduce(
        (sum, node) =>
          node.type === 'element'
            ? sum + (hasClass(node, name) ? 1 : count(node.children, name))
            : sum,
        0
      )
    return {
      tree: { type: 'root', children },
      marked: { type: 'root', children: marked },
      changes,
      added: count(children, MARKS.added),
      removed: count(children, MARKS.removed)
    }
  }
}
