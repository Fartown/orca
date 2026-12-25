// @vitest-environment happy-dom
import type { Nodes, Root } from 'mdast'
import { expect, test } from 'vitest'
import { parseGrowingMobileMarkdownTree } from '../components/markdown/parsing/mobile-markdown-growing-tree'
import { parseMobileMarkdownTree } from '../components/markdown/parsing/mobile-markdown-tree'

/** What a node shows: of a cell, its row and column, and how many of them it covers if not one. */
function read(node: Nodes): string {
  if (node.type === 'image') {
    return `图[${node.url}]`
  }
  if (!('children' in node)) {
    return 'value' in node ? node.value : node.type === 'break' ? '/' : node.type
  }
  const layout = node.type === 'blockquote' ? node.data?.layout : undefined
  const isText = node.type === 'paragraph' || node.type === 'heading'
  const isSpan = isText || node.type === 'htmlSpan'
  const inside = node.children.map(read).join(isSpan ? '' : ' ')
  if (isText) {
    return node.data && 'side' in node.data ? `${inside}@${String(node.data.side)}` : inside
  }
  if (layout?.name === 'row') {
    return inside
  }
  if (layout?.name === 'cell') {
    const { row, column, rowSpan, columnSpan } = layout
    const span = rowSpan * columnSpan === 1 ? '' : ` ${rowSpan}×${columnSpan}`
    return `${row},${column}${span}(${inside})`
  }
  return `${layout?.name ?? (node.type === 'htmlSpan' ? (node.colors ?? node.tag) : node.type)}(${inside})`
}
const shown = (source: string, isChat = false, growing = false): string[] =>
  parseMobileMarkdownTree(source, growing, isChat, undefined, !isChat).children.map(read)

const cell = (html: string): string =>
  shown(`<table><tr><td>${html}</td></tr></table>`)[0]!.slice('table(0,0('.length, -2)

const MERGED = `<table><colgroup><col width="150"/><col width="150"/><col width="150"/></colgroup><thead><tr><th vertical-align="top">列A</th><th vertical-align="top">列B</th><th vertical-align="top">列C</th></tr></thead><tbody><tr><td colspan="2" vertical-align="top">合并两列</td><td vertical-align="top">c1</td></tr><tr><td rowspan="2" vertical-align="top">合并两行</td><td vertical-align="top">b2</td><td vertical-align="top">c2</td></tr><tr><td vertical-align="top">b3</td><td vertical-align="top">c3</td></tr></tbody></table>`
const MERGED_SHOWN =
  'table(0,0(列A) 0,1(列B) 0,2(列C) 1,0 1×2(合并两列) 1,2(c1) 2,0 2×1(合并两行) 2,1(b2) 2,2(c2) 3,1(b3) 3,2(c3))'

const README = `<table>
<tr>
<td width="50%" valign="middle">

### 左边

- 甲

</td>
<td>

<callout emoji="💡">

右边

</callout>

</td>
</tr>
</table>`
const README_SHOWN = 'table(0,0(左边 list(listItem(甲))) 0,1(callout(右边)))'

test('a merged cell has the places a browser gives it, wherever the table stands', () => {
  expect(shown(`前\n\n${MERGED}\n\n后`)).toEqual(['前', MERGED_SHOWN, '后'])
  expect(shown(`<p>前</p>${MERGED}<p>后</p>`)).toEqual(['前', MERGED_SHOWN, '后'])
  expect(shown(`1. 项\n   ${MERGED}\n2. 二`)).toEqual([
    `list(listItem(项 ${MERGED_SHOWN}) listItem(二))`
  ])
  expect(shown(`> ${MERGED}`)).toEqual([`blockquote(${MERGED_SHOWN})`])
  expect(shown(`<callout emoji="💡">\n\n${MERGED}\n\n</callout>`)).toEqual([
    `callout(${MERGED_SHOWN})`
  ])
  expect(shown(README)).toEqual([README_SHOWN])
})

test('every place is covered once, whatever the cells say they cover', () => {
  const grid = (...rows: string[]): string[] =>
    shown(`<table>${rows.map((row) => `<tr>${row}</tr>`).join('')}</table>`)
  // A short row is filled up; a cell ends where the table does.
  expect(grid('<td>a</td><td>b</td>', '<td>c</td>')).toEqual(['table(0,0(a) 0,1(b) 1,0(c) 1,1())'])
  expect(grid('<td>a</td><td>b</td>', '<td colspan="9" rowspan="9">c</td>')).toEqual([
    'table(0,0(a) 0,1(b) 1,0 1×2(c))'
  ])
  expect(grid('<td rowspan="0">a</td><td>b</td>', '<td>c</td>')).toEqual([
    'table(0,0 2×1(a) 0,1(b) 1,1(c))'
  ])
  // One does not lie over another, and what nothing starts in is not there.
  expect(grid('<td>a</td><td rowspan="2">b</td><td>c</td>', '<td colspan="3">d</td>')).toEqual([
    'table(0,0(a) 0,1 2×1(b) 0,2(c) 1,0(d) 1,2())'
  ])
  expect(grid('<td colspan="2" rowspan="2">a</td><td rowspan="2">b</td>', '')).toEqual([
    'table(0,0(a) 0,1(b))'
  ])
})

test('a cell covers no rows past its part of the table, and the footer is last', () => {
  const head = '<thead><tr><th rowspan="0">姓名</th><th>年龄</th></tr></thead>'
  const body = '<tbody><tr><td rowspan="9">张三</td><td>20</td></tr><tr><td>21</td></tr></tbody>'
  const foot = '<tfoot><tr><td>共</td><td>1</td></tr></tfoot>'
  const table = 'table(0,0(姓名) 0,1(年龄) 1,0 2×1(张三) 1,1(20) 2,1(21) 3,0(共) 3,1(1))'
  expect(shown(`<table>${head}${body}${foot}</table>`)).toEqual([table])
  expect(shown(`<table>${head}${foot}${body}</table>`)).toEqual([table])
})

test('a table that would be huge once filled up has only the cells it is written with', () => {
  const [first, second] = ['<td>一</td>'.repeat(1000), '<tr><td>二</td></tr>'.repeat(1000)]
  const [table] = shown(`<table><tr>${first}</tr>${second}</table>`)
  expect(table?.match(/\(一\)/g)).toHaveLength(1000)
  expect(table?.match(/\(二\)/g)).toHaveLength(1000)
  expect(table).not.toContain('()')
})

test('a column has the width it is written with, unless that says nothing in pixels', () => {
  const widths = (columns: string, row = '<td>a</td><td>b</td><td>c</td>'): unknown => {
    const source = `<table>${columns}<tr>${row}</tr></table>`
    const [table] = parseMobileMarkdownTree(source, false, false, undefined, true).children
    const layout = table?.type === 'blockquote' ? table.data?.layout : undefined
    return layout?.name === 'table' && layout.widths
  }
  const group = (...columns: string[]): string => `<colgroup>${columns.join('')}</colgroup>`
  expect(widths('')).toEqual([0, 0, 0])
  expect(widths(group('<col width="80"/>', '<col width="420"/>', '<col width="120px"/>'))).toEqual([
    80, 420, 120
  ])
  expect(widths(group('<col span="2" width="90">', '<col>'))).toEqual([90, 90, 0])
  expect(
    widths('<colgroup span="2" width="90"></colgroup><colgroup width="70"><col></colgroup>')
  ).toEqual([90, 90, 70])
  expect(widths(group('<col width="0">', '<col width="50%">', '<col width="auto">'))).toEqual([
    0, 0, 0
  ])
  // More of them than there are columns, or fewer.
  expect(widths(group('<col span="99999999999" width="90">'))).toEqual([90, 90, 90])
  expect(widths(group('<col width="90">'))).toEqual([90, 0, 0])
  // Two columns that every row has as one are one, as wide as both.
  const merged = '<td>a</td><td colspan="2">b</td><td colspan="9">c</td>'
  expect(
    widths(group('<col span="2" width="100">', '<col width="60">', '<col width="70">'), merged)
  ).toEqual([100, 160, 70])
})

test('a table that is never closed takes nothing after it in', () => {
  const unclosed = MERGED.replace(/<\/tbody>.*/, '')
  const after = '后面\n\n- 甲\n\n<p>乙</p>'
  const afterShown = ['后面', 'list(listItem(甲))', '乙']
  expect(shown(`${unclosed}\n\n${after}`)).toEqual([MERGED_SHOWN, ...afterShown])
  expect(shown(`${unclosed}\n\n${after}`, true)).toEqual([MERGED_SHOWN, ...afterShown])
  expect(shown(`${README.replace('</table>', '')}\n\n${after}\n\n${MERGED}`)).toEqual([
    README_SHOWN,
    ...afterShown,
    MERGED_SHOWN
  ])
  expect(shown(`<table>\n<tr><td>a<td>b\n\n${after}`)).toEqual([
    'table(0,0(a) 0,1(b))',
    ...afterShown
  ])
  // Not even another table, though its last cell is open.
  expect(shown(`<table><tr><td>a<td>b\n\n${after}\n\n${MERGED}\n\n后`)).toEqual([
    'table(0,0(a) 0,1(b))',
    ...afterShown,
    MERGED_SHOWN,
    '后'
  ])
  // Nothing of one without cells is lost either.
  expect(shown(`<table>\n<caption>名字</caption>\n\n${after}`)).toEqual(['名字', ...afterShown])
})

test('a table in a table stays in its cell', () => {
  const inner = '<table><tr><td>里</td></tr></table>'
  expect(shown(`<table><tr><td>一${inner}二</td><td>三</td></tr></table>\n\n后`)).toEqual([
    'table(0,0(一 table(0,0(里)) 二) 0,1(三))',
    '后'
  ])
  expect(shown(`<table><tr><td>\n\n一\n\n${inner}\n\n二\n\n</td></tr></table>\n\n后`)).toEqual([
    'table(0,0(一 table(0,0(里)) 二))',
    '后'
  ])
})

test('what is in a cell is read as HTML, and its words are not Markdown', () => {
  expect(cell('1 * 2 * 3 &lt;b&gt;&nbsp;_a_ `c` # d\n  e')).toBe('1 * 2 * 3 <b>\u00a0_a_ `c` # d e')
  expect(cell('<p>一<br/>行</p><p align="right">二</p>')).toBe('一/行 二@right')
  expect(cell('<ul><li>甲<ul><li>乙</li></ul></li></ul><ol><li seq="3">三</li></ol>')).toBe(
    'list(listItem(甲 list(listItem(乙)))) list(listItem(三))'
  )
  expect(cell('<span style="color: rgb(216,57,49)">红</span><ins>线</ins><a href="x">链</a>')).toBe(
    'color: rgb(216,57,49)(红)ins(线)link(链)'
  )
  expect(cell('字<img src="@./a%20b.png" width="80"/>字')).toBe('字 图[./a%20b.png] 字')
  expect(cell('<img src="a.png?b=1&amp;c=2" alt="d > e">')).toBe('图[a.png?b=1&c=2]')
  expect(cell('<a href="x">\n<img src="a.png">\n<br><b>名字</b></a>')).toBe(
    'link(图[a.png]) link(strong(名字))'
  )
  expect(cell('<callout emoji="💡"><p>重点</p></callout>')).toBe('callout(重点)')
  expect(cell('上<whiteboard type="svg" path="@./b.svg"></whiteboard>下')).toBe('上 ./b.svg 下')
  expect(cell('<checkbox done="true">做完</checkbox><checkbox done="false">没做</checkbox>')).toBe(
    'list(listItem(做完) listItem(没做))'
  )
})

test('layout tags in a cell that belong to no other are as if they were not there', () => {
  expect(cell('<grid><column>甲</column><column>乙</column></grid>')).toBe(
    'grid(column(甲) column(乙))'
  )
  expect(cell('<grid>甲<column>乙</column>丙</grid>')).toBe('甲乙丙')
  expect(cell('甲<callout emoji="💡">乙</column>丙<grid></grid>')).toBe('甲乙丙')
  expect(cell('<callout>甲<grid>乙</callout>丙</grid>丁')).toBe('callout(甲乙) 丙丁')
})

test('a reply that stops in its table hides what could be a tag, and nothing else', () => {
  const stopped = (html: string, growing: boolean): string[] =>
    shown(`<table><tr><td>${html}`, true, growing)
  for (const growing of [true, false]) {
    expect(stopped('温度 < 5 时报警', growing)).toEqual(['table(0,0(温度 < 5 时报警))'])
    expect(stopped('1 < 2</td><td>a < b', growing)).toEqual(['table(0,0(1 < 2) 0,1(a < b))'])
  }
  for (const tag of ['<', '</', '</td', '<b', '<td colspan="2"']) {
    expect(stopped(`温度${tag}`, true)).toEqual(['table(0,0(温度))'])
  }
  // Once the reply is written, it is no tag.
  expect(stopped('温度<', false)).toEqual(['table(0,0(温度<))'])
})

test('while a reply is written its table never shows a tag, and ends up as read at once', () => {
  const link = (): void => {}
  for (const table of [MERGED, README]) {
    const whole = `前\n\n${table}\n\n后面的字`
    let cache: Parameters<typeof parseGrowingMobileMarkdownTree>[0] = null
    let root: Root = { type: 'root', children: [] }
    for (let end = 4; end <= whole.length; end += 1) {
      const source = whole.slice(0, end)
      ;({ root, cache } = parseGrowingMobileMarkdownTree(cache, source, true, true, link))
      const [before, ...after] = root.children.map(read)
      expect(before).toBe('前')
      // Its first character alone could be anything.
      expect([source, source.endsWith('\n<') ? '' : after.join(' ')]).toEqual([
        source,
        expect.not.stringMatching(/[<>"]|\bt[dhr]\b|span/)
      ])
    }
    expect(root.children.map(read)).toEqual(shown(whole, true))
  }
})
