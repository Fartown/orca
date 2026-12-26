import type StateBlock from 'markdown-it/lib/rules_block/state_block.mjs'
import type StateCore from 'markdown-it/lib/rules_core/state_core.mjs'
import type { Nodes, Parent, Root, RootContent } from 'mdast'
import {
  calloutLook,
  columnShare,
  type CalloutLook
} from '../../../src/shared/markdown-embed-blocks/layout-look'
import {
  layoutTagLineEnd,
  mentionsLayoutTag,
  readLayoutTags,
  withoutLayoutTags,
  type LayoutTag
} from '../../../src/shared/markdown-embed-blocks/layout-tag'
import { holdsBlocks, layOutTags } from '../../../src/shared/markdown-embed-blocks/layout-tree'
import type { Token } from '../components/markdown/blocks/mobile-markdown-code-nodes'
import type { MathEnv } from '../components/markdown/math/mobile-markdown-math'
import type { TableCell } from './html-blocks'
import { keepLooks } from './html-looks'
import { followTables, layOutTables, mentionsTable, noTables } from './html-tables'
import { followSides, groupBySide, mentionsSide, type OpenTag, type TextSide } from './text-sides'

export { placeBySide } from './text-sides'

/** What a quote in the tree is when a document laid out its blocks, and nobody quoted anything. */
export type MobileLayout =
  | { name: 'callout'; look: CalloutLook }
  | { name: 'grid' }
  | { name: 'column'; share: number }
  | { name: 'side'; side: TextSide }
  /** A column that does not say how wide it is has a width of 0. */
  | { name: 'table'; widths: number[] }
  | { name: 'row' }
  | ({ name: 'cell' } & TableCell)

/** Makes every line of layout tags a block of its own, so the lines around it are still Markdown. */
export function layoutTagLine(
  state: StateBlock,
  startLine: number,
  _endLine: number,
  silent: boolean
): boolean {
  const start = state.bMarks[startLine]! + state.tShift[startLine]!
  const end =
    state.src[start] === '<' && state.sCount[startLine]! - state.blkIndent < 4
      ? layoutTagLineEnd(state.src, start)
      : null
  if (end === null) {
    return false
  }
  if (!silent) {
    const token = state.push('html_block', '', 0)
    token.content = state.src.slice(start, end)
    token.map = [startLine, startLine + 1]
    state.line = startLine + 1
  }
  return true
}

/** Stands for the `<` and `>` of a held tag: the parser takes this character out of every source. */
const HELD = '\0'

const holdsTags = ({ env, src }: StateCore): boolean =>
  env.chatMath === true && mentionsLayoutTag(src)

const eachToken = (tokens: readonly Token[], change: (token: Token) => void): void =>
  tokens.forEach((token) => {
    change(token)
    token.children?.forEach(change)
  })

/** Chat shows a tag it does not know as typed; as on desktop, that rule never sees a layout tag. */
export function holdLayoutTags(state: StateCore): void {
  if (!holdsTags(state)) {
    return
  }
  eachToken(state.tokens, (token) => {
    if (token.type !== 'html_block' && token.type !== 'html_inline') {
      return
    }
    const { content } = token
    let held = ''
    let read = 0
    for (const { start, end } of readLayoutTags(content)) {
      held += content.slice(read, start) + HELD + content.slice(start + 1, end - 1) + HELD
      read = end
    }
    token.content = held + content.slice(read)
  })
}

const releaseTags = (text: string): string =>
  text.includes(HELD) ? text.replace(new RegExp(`${HELD}([^${HELD}]*)${HELD}`, 'g'), '<$1>') : text

export function releaseLayoutTags(state: StateCore): void {
  if (!holdsTags(state)) {
    return
  }
  const { typedTags = [] }: MathEnv = state.env
  typedTags.forEach((tag, index) => {
    typedTags[index] = releaseTags(tag)
  })
  eachToken(state.tokens, (token) => {
    token.content = releaseTags(token.content)
  })
}

function layoutOf({ name, attributes }: LayoutTag): MobileLayout {
  return name === 'callout'
    ? { name, look: calloutLook(attributes) }
    : name === 'column'
      ? { name, share: columnShare(attributes) }
      : { name }
}

const layoutQuote = (tag: LayoutTag): Parent & RootContent => ({
  type: 'blockquote',
  children: [],
  data: { layout: layoutOf(tag) }
})

/** A tag without the other one, or inside other HTML, is shown as if it was not there. */
function dropLoneTags(node: Nodes): void {
  if (node.type === 'html') {
    node.value = withoutLayoutTags(node.value)
  } else if (holdsBlocks(node)) {
    node.children.forEach(dropLoneTags)
  }
}

/** Puts the blocks of an HTML table, of Feishu's layout tags, or in aligned HTML into one quote. */
export function layOutBlocks(root: Root, source: string, takesRest: boolean): Root {
  if (mentionsTable(source)) {
    layOutTables(root, takesRest)
  }
  if (mentionsLayoutTag(source)) {
    layOutTags(root, { takesRest, splitsHtml: true, makeBlock: layoutQuote })
    dropLoneTags(root)
  }
  if (mentionsSide(source)) {
    groupBySide(root)
  }
  keepLooks(root)
  return root
}

/** The places of the blocks that a tag before them has in it, so they are only drawn with it. */
export function blocksInsideTags(tokens: readonly Token[]): ReadonlySet<number> {
  const inside = new Set<number>()
  const layouts: string[] = []
  const sides: OpenTag[] = []
  let tables = noTables()
  const read = (html: string): void => {
    for (let end = followTables(html, tables); end; end = followTables(html, tables, end.at)) {
      tables = noTables()
    }
    for (const { name, closes } of readLayoutTags(html)) {
      if (!closes) {
        layouts.push(name)
      } else if (layouts.includes(name)) {
        layouts.length = layouts.lastIndexOf(name)
      }
    }
    followSides(html, sides)
  }
  tokens.forEach(({ type, level, content, children }, index) => {
    if (
      level === 0 &&
      (layouts.length + tables.cells.length > 0 || sides.some(({ side }) => side))
    ) {
      inside.add(index)
    }
    if (level === 0 && type === 'html_block') {
      read(content)
    } else if (level === 1 && type === 'inline') {
      children?.forEach((child) => child.type === 'html_inline' && read(child.content))
    }
  })
  return inside
}
