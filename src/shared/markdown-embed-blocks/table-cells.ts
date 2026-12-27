import { readStartTagAttributes } from '../text/html-start-tag-attributes'
import { HTML_COMMENT, TAG_ATTRIBUTES } from './layout-tag'
import { readCellColor } from './page-colors'

const COLOR = '(?:#[\\da-f]{6}|rgba?\\([\\d.,]+\\))'
const CELL_STYLE = new RegExp(
  `^(?:--cell-fill:${COLOR};--cell-fill-dark:${COLOR})?;?(?:vertical-align:(?:top|middle|bottom))?$`
)
/** What the sanitizers let through on a cell. */
export const CELL_ATTRIBUTES: [string, RegExp][] = [['style', CELL_STYLE]]
/** The tags that say how wide the columns are, next to the others of a table. */
export const COLUMN_TAGS = ['colgroup', 'col']

const CELL = new RegExp(`${HTML_COMMENT}|<(t[dh])(${TAG_ATTRIBUTES})\\s*>`, 'gi')

function cellStyle(attributes: ReadonlyMap<string, string>): string {
  const fill = readCellColor(attributes.get('background-color'))
  const [align] = /^(?:top|middle|bottom)$/i.exec(attributes.get('vertical-align') ?? '') ?? []
  return [
    ...(fill ? [`--cell-fill:${fill.light}`, `--cell-fill-dark:${fill.dark}`] : []),
    ...(align ? [`vertical-align:${align.toLowerCase()}`] : [])
  ].join(';')
}

/** Feishu writes how a cell looks in attributes of its own, which HTML does not know. */
export const styleTableCells = (html: string): string =>
  html.replace(CELL, (written: string, name: string | undefined, attributes = '') => {
    const style = name && cellStyle(readStartTagAttributes(attributes))
    return style ? `<${name} style="${style}"${attributes}>` : written
  })
