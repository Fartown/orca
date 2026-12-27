import type { Data, Root, RootContent } from 'mdast'
import type { Construct, Extension as SyntaxExtension, State } from 'micromark-util-types'
import type { Position } from 'unist'
import { layoutProperties, type LayoutProperties } from './layout-look'
import {
  layoutTagLineEnd,
  mentionsLayoutTag,
  pairLayoutTags,
  readLayoutTags,
  type LayoutPart,
  type LayoutTag
} from './layout-tag'
import { layOutTags } from './layout-tree'

/** A callout, a grid or a column with the blocks between its tags. */
export type LayoutBlock = {
  type: 'layoutBlock'
  children: RootContent[]
  data: Data & { hName: 'div'; hProperties: LayoutProperties }
  position?: Position
}

declare module 'mdast' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface.
  interface RootContentMap {
    layoutBlock: LayoutBlock
  }
}

const LESS_THAN = 60
const isLineEnd = (code: number | null): boolean => code === null || code < -2

/** Makes every line of layout tags a block of its own, so the lines around it are still Markdown. */
export function layoutTagSyntax(source: string): SyntaxExtension {
  const line: Construct = {
    name: 'layoutTagLine',
    tokenize(effects, ok, nok) {
      const isTagLine = layoutTagLineEnd(source, this.now().offset) !== null
      const inside: State = (code) => {
        if (isLineEnd(code)) {
          effects.exit('htmlFlowData')
          effects.exit('htmlFlow')
          return ok(code)
        }
        effects.consume(code)
        return inside
      }
      return (code) => {
        if (!isTagLine) {
          return nok(code)
        }
        effects.enter('htmlFlow')
        effects.enter('htmlFlowData')
        return inside(code)
      }
    }
  }
  return { flow: { [LESS_THAN]: line } }
}

const layoutBlock = (tag: LayoutTag): LayoutBlock => ({
  type: 'layoutBlock',
  children: [],
  data: { hName: 'div', hProperties: layoutProperties(tag) }
})

export const layOutTree = (tree: Root, takesRest: boolean): void =>
  layOutTags(tree, { takesRest, makeBlock: layoutBlock })

function startTag(tag: LayoutTag): string {
  const { className, dataEmoji, style } = layoutProperties(tag)
  const emoji = dataEmoji ? ` data-emoji="${dataEmoji}"` : ''
  return `<div class="${className.join(' ')}"${emoji}${style ? ` style="${style}"` : ''}>`
}

/** The same for tags inside other HTML, such as the cell of a table, which no Markdown is read in. */
export function layOutTagsInHtml(html: string): string {
  if (!mentionsLayoutTag(html)) {
    return html
  }
  const parts: LayoutPart[] = []
  let read = 0
  const readTo = (end: number): void => {
    if (html.slice(read, end).trim()) {
      parts.push({ tag: null })
    }
  }
  for (const tag of readLayoutTags(html)) {
    readTo(tag.start)
    parts.push({ tag })
    read = tag.end
  }
  readTo(html.length)
  const pairs = pairLayoutTags(parts)
  const taken = new Set([...pairs.keys(), ...pairs.values()])
  let result = ''
  let copied = 0
  parts.forEach(({ tag }, index) => {
    if (tag && taken.has(index)) {
      result += html.slice(copied, tag.start) + (tag.closes ? '</div>' : startTag(tag))
      copied = tag.end
    }
  })
  return result + html.slice(copied)
}
