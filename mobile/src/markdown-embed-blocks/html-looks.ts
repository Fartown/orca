import type { Nodes } from 'mdast'
import { holdsBlocks } from '../../../src/shared/markdown-embed-blocks/layout-tree'
import { BLOCKS } from './html-blocks'

/** The tags that say how the words in them look. */
const LOOK_NAMES = 'b|del|em|i|ins|s|span|strike|strong|su[bp]|u'
const LOOK = new RegExp(`<(?:${LOOK_NAMES})[\\s>]`, 'i')
const LOOK_NAME = new RegExp(`^(?:${LOOK_NAMES})$`)
const CODE_NAME = /^(?:code|kbd|samp)$/
const CODE_OR_TAG = /`[^`\n]+`|<(\/?)([a-z][\w-]*)(?:[^<>"']|"[^"]*"|'[^']*')*>/gi
/** With nothing else on its line, a tag would start a block of HTML. */
const TAG_LINE = new RegExp(`^((?:<br\\s*/?>|<(?:${LOOK_NAMES})(?:\\s[^<>]*)?>)+)\\s*\\n`, 'gim')

function withLooksAsText(html: string): string {
  if (!LOOK.test(html) || /<pre[\s>]|```/i.test(html)) {
    return html
  }
  let codes = 0
  let looks = 0
  let holdsMore = false
  const result = html
    .replace(/^[ \t]+/gm, '')
    .replace(/(<br\s*\/?>)\s+/gi, '$1')
    .replace(TAG_LINE, '$1')
    .replace(CODE_OR_TAG, (part: string, slash = '', written = '') => {
      const name = written.toLowerCase()
      const isLook = LOOK_NAME.test(name)
      if (CODE_NAME.test(name)) {
        codes = Math.max(0, codes + (slash ? -1 : 1))
      } else if (codes === 0 && isLook) {
        looks = Math.max(0, looks + (slash ? -1 : 1))
      } else if (looks > 0 && !slash && (name === 'img' || BLOCKS.has(name))) {
        holdsMore = true
      }
      return codes === 0 && (isLook || (looks > 0 && name === 'br'))
        ? `&lt;${part.slice(1, -1).replace(/&/g, '&amp;')}&gt;`
        : part
    })
  return holdsMore ? html : result
}

/**
 * Writes the tags in HTML that say how words look as text, which HTML that becomes Markdown keeps.
 * There they are tags again, and are read as those in any paragraph.
 */
export function keepLooks(node: Nodes): void {
  if (node.type === 'html') {
    node.value = withLooksAsText(node.value)
  } else if (holdsBlocks(node)) {
    node.children.forEach(keepLooks)
  }
}
