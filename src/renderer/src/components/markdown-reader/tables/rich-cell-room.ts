import { mergeAttributes } from '@tiptap/core'
import { TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { cellRoom } from './cell-room'

/** Read when the cell is drawn, so that its column does not move while one types in it. */
const roomOf = (node: ProseMirrorNode, isHeading: boolean): { style?: string } =>
  node.attrs.colspan > 1
    ? {}
    : { style: cellRoom(node.textBetween(0, node.content.size, '\n', '\n'), isHeading) }

const RoomyTableCell = TableCell.extend({
  renderHTML({ node, HTMLAttributes }) {
    return [
      'td',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, roomOf(node, false)),
      0
    ]
  }
})

const RoomyTableHeader = TableHeader.extend({
  renderHTML({ node, HTMLAttributes }) {
    return [
      'th',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, roomOf(node, true)),
      0
    ]
  }
})

/** What the table of the editor is made of. */
export const RICH_TABLE_PARTS = [TableRow, RoomyTableHeader, RoomyTableCell]
