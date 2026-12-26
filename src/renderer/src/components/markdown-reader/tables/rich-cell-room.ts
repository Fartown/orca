import { mergeAttributes } from '@tiptap/core'
import { TableRow } from '@tiptap/extension-table'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { richMarkdownTableCells } from '@/components/editor/rich-markdown/tables/rich-markdown-table'
import { cellRoom } from './cell-room'

/** Read when the cell is drawn, so that its column does not move while one types in it. */
const roomOf = (node: ProseMirrorNode, isHeading: boolean): { style?: string } =>
  node.attrs.colspan > 1
    ? {}
    : { style: cellRoom(node.textBetween(0, node.content.size, '\n', '\n'), isHeading) }

const roomyTableCells = richMarkdownTableCells.map((cell) => {
  const isHeading = cell.name === 'tableHeader'
  return cell.extend({
    renderHTML({ node, HTMLAttributes }) {
      return [
        isHeading ? 'th' : 'td',
        mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, roomOf(node, isHeading)),
        0
      ]
    }
  })
})

/** What the table of the editor is made of. */
export const RICH_TABLE_PARTS = [TableRow, ...roomyTableCells]
