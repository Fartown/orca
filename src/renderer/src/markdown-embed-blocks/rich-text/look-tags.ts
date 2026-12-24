import type { Fragment, Node, ResolvedPos } from '@tiptap/pm/model'
import { decodeHtmlEntities } from '../../../../shared/text/html-entities'
import { readStartTagAttributes } from '../../../../shared/text/html-start-tag-attributes'
import { readTextColors } from '../text-colors'

export type LookTag = { node: Node; from: number; to: number }
/** The attributes of what is to look like it. */
type Shown = { class?: string; style: string }
/** Two tags with something between them, and how that looks. */
export type Look = { shown: Shown; open: LookTag; close: LookTag }
type Tag = LookTag & { name: string; shown: Shown | null; closes: boolean }
/** `byTag` has the look of each tag, by where the tag starts. */
type Looks = { looks: readonly Look[]; byTag: ReadonlyMap<number, Look> }

const TAG = /^\s*<(\/?)(ins|u|span|div)\b([^>]*)>\s*$/i

function readShown(name: string, attributes: ReadonlyMap<string, string>): Shown | null {
  if (name === 'div') {
    const align = attributes.get('align')?.toLowerCase()
    return align && /^(?:left|center|right)$/.test(align) ? { style: `text-align: ${align}` } : null
  }
  if (name === 'span') {
    const look = readTextColors(decodeHtmlEntities(attributes.get('style') ?? ''))
    return look && { class: look.classes.join(' '), style: look.style }
  }
  return { style: 'text-decoration: underline' }
}

function readTag(node: Node, from: number): Tag | null {
  const isBlock = node.type.name === 'rawMarkdownHtmlBlock'
  if (!isBlock && node.type.name !== 'rawMarkdownHtmlInline') {
    return null
  }
  const [, slash, written = '', attributes = ''] = TAG.exec(String(node.attrs.value)) ?? []
  const name = written.toLowerCase()
  return name && (name === 'div') === isBlock
    ? {
        node,
        name,
        shown: readShown(name, readStartTagAttributes(attributes)),
        closes: slash === '/',
        from,
        to: from + node.nodeSize
      }
    : null
}

const known = new WeakMap<Node | Fragment, Looks>()

/** The pairs of tags among the children of `parent`, an inner one before the one around it. */
export function looksOf(parent: Node | Fragment): Looks {
  const found = known.get(parent)
  if (found) {
    return found
  }
  const looks: Look[] = []
  const open: { tag: Tag; isEmpty: boolean }[] = []
  parent.forEach((child, offset) => {
    const tag = readTag(child, offset)
    if (!tag) {
      open.forEach((opening) => (opening.isEmpty = false))
    } else if (!tag.closes) {
      open.push({ tag, isEmpty: true })
    } else {
      const at = open.findLastIndex(({ tag: { name } }) => name === tag.name)
      const [opening] = at === -1 ? [] : open.splice(at)
      if (opening?.tag.shown && !opening.isEmpty) {
        looks.push({ shown: opening.tag.shown, open: opening.tag, close: tag })
      }
    }
  })
  const byTag = new Map(
    looks.flatMap((look) => [look.open, look.close].map(({ from }) => [from, look] as const))
  )
  const result = { looks, byTag }
  known.set(parent, result)
  return result
}

/** Visits what holds pairs of tags between `from` and `to`, with the position its content starts at. */
export function forEachLooks(
  doc: Node,
  visit: (looks: Looks, start: number, parent: Node) => void,
  from = 0,
  to = doc.content.size
): void {
  visit(looksOf(doc), 0, doc)
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isLeaf && !node.isInline) {
      visit(looksOf(node), pos + 1, node)
    }
    return !node.isTextblock
  })
}

/** Whether the node beside `$pos`, before it or after it, is a tag that only shows in how text looks. */
export function isLookTagBeside($pos: ResolvedPos, step: 1 | -1): boolean {
  const node = step < 0 ? $pos.nodeBefore : $pos.nodeAfter
  return (
    node !== null &&
    !node.isText &&
    looksOf($pos.parent).byTag.has($pos.parentOffset - (step < 0 ? node.nodeSize : 0))
  )
}

/** Whether there is anything but tags between two places in `parent`. */
export function hasContentBetween(parent: Node, from: number, to: number): boolean {
  let isFound = false
  if (from < to) {
    parent.nodesBetween(from, to, (node, offset) => {
      isFound ||= readTag(node, offset) === null
      return false
    })
  }
  return isFound
}
