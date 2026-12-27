import type { Nodes } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { expect, it } from 'vitest'
import { remarkEmbedTags } from './remark-embed-tags'

/** Each block of the document with what is in it; a layout block by its class and look. */
function blocks(source: string, takesRest = false): string[] {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkEmbedTags, { takesRest })
  const tree = processor.parse(source)
  processor.runSync(tree)
  const name = (node: Nodes): string =>
    node.type === 'layoutBlock'
      ? node.data.hProperties.className[0].slice('orca-'.length) +
        (node.data.hProperties.dataEmoji ?? '')
      : node.type
  const read = (node: Nodes): string =>
    'children' in node
      ? `${name(node)}(${node.children.map(read).join('|')})`
      : 'value' in node
        ? node.value
        : node.type
  return tree.children.map(read)
}

const COLUMNS = `<grid>
<column width-ratio="0.500000">

左

</column>
<column width-ratio="0.500000">

- 右

</column>
</grid>`

it('puts what is between two tags into one block, as Feishu writes them and as people do', () => {
  expect(blocks(`前\n\n<callout emoji="🎁">\n\n# 标题\n\n- 甲\n- 乙\n\n</callout>\n\n后`)).toEqual([
    'paragraph(前)',
    'callout🎁(heading(标题)|list(listItem(paragraph(甲))|listItem(paragraph(乙))))',
    'paragraph(后)'
  ])
  // Without blank lines HTML would take the content for its own, and a list the closing tag.
  expect(blocks('前\n<callout emoji="🎁">\n**重**点\n- 甲\n- 乙\n</callout>\n后')).toEqual([
    'paragraph(前)',
    'callout🎁(paragraph(strong(重)|点)|list(listItem(paragraph(甲))|listItem(paragraph(乙))))',
    'paragraph(后)'
  ])
  expect(blocks('<callout emoji="🎁">一行 `码`</callout>')).toEqual([
    'callout🎁(paragraph(一行 |码))'
  ])
  expect(blocks('<callout emoji="🎁">一\n\n二</callout> 后')).toEqual([
    'callout🎁(paragraph(一)|paragraph(二))',
    'paragraph(后)'
  ])
  expect(blocks(COLUMNS)).toEqual([
    'grid(column(paragraph(左))|column(list(listItem(paragraph(右)))))'
  ])
  expect(blocks(COLUMNS.replaceAll('\n', ''))).toEqual([
    'grid(column(paragraph(左))|column(paragraph(- 右)))'
  ])
})

it('leaves tags alone that a sentence names', () => {
  expect(blocks('提到 <callout> 这个词和 </callout> 这个词')).toEqual([
    'paragraph(提到 |<callout>| 这个词和 |</callout>| 这个词)'
  ])
  expect(blocks('前\n<callout emoji="🎁">一</callout><callout emoji="📌">二</callout>')).toEqual([
    'paragraph(前)',
    'callout🎁(paragraph(一))',
    'callout📌(paragraph(二))'
  ])
  const named = '提到 <callout> 这个词和 </callout> 这个词'
  expect(blocks(`<callout emoji="🎁">\n\n${named}\n\n后\n\n</callout>`)).toEqual([
    'callout🎁(paragraph(提到 |<callout>| 这个词和 |</callout>| 这个词)|paragraph(后))'
  ])
  expect(blocks('<callout emoji="🎁">提到 <callout> 这个词</callout>')).toEqual([
    'callout🎁(paragraph(提到 |<callout>| 这个词))'
  ])
})

it('nests blocks, and finds them in quotes and lists', () => {
  expect(
    blocks(COLUMNS.replace('左', `<callout emoji="🎁">\n\n左\n\n${COLUMNS}\n\n</callout>`))
  ).toEqual([
    'grid(column(callout🎁(paragraph(左)|grid(column(paragraph(左))|column(list(listItem(paragraph(右)))))))|column(list(listItem(paragraph(右)))))'
  ])
  expect(
    blocks(
      '> <callout emoji="🎁">\n>\n> 引\n>\n> </callout>\n\n- 项\n\n  <callout emoji="📌">\n  内\n  </callout>'
    )
  ).toEqual([
    'blockquote(callout🎁(paragraph(引)))',
    'list(listItem(paragraph(项)|callout📌(paragraph(内))))'
  ])
})

it('shows what is between tags that do not belong together as if they were not there', () => {
  expect(blocks('<callout emoji="🎁">\n\n一\n\n二')).toEqual(['paragraph(一)', 'paragraph(二)'])
  expect(blocks('一\n\n</callout>\n\n二')).toEqual(['paragraph(一)', 'paragraph(二)'])
  expect(blocks('<column>\n\n一\n\n</column>')).toEqual(['paragraph(一)'])
  expect(blocks(`<grid>\n\n说明\n\n<column>\n\n一\n\n</column>\n</grid>`)).toEqual([
    'paragraph(说明)',
    'paragraph(一)'
  ])
  expect(blocks('<callout emoji="🎁">\n\n<grid>\n<column>\n\n一\n\n</grid>\n\n</callout>')).toEqual(
    ['callout🎁(paragraph(一))']
  )
  expect(blocks('说一下 <callout> 这个标签')).toEqual(['paragraph(说一下 |<callout>| 这个标签)'])
  expect(blocks('```html\n<callout>\n</callout>\n```')).toEqual(['<callout>\n</callout>'])
})

it('frames the cells of a table that is written as HTML', () => {
  expect(
    blocks(
      '<table><tr><td><callout emoji="🎁" background-color="light-red"><p>字</p></callout></td><td></callout></td></tr></table>'
    )
  ).toEqual([
    '<table><tr><td><div class="orca-callout" data-emoji="🎁" style="--callout-fill:rgb(254,241,241);--callout-fill-dark:rgba(240,91,86,0.22)"><p>字</p></div></td><td></callout></td></tr></table>'
  ])
})

it('takes the rest for a block that is still being written, but not for a tag in a sentence', () => {
  expect(blocks('<callout emoji="🎁">\n\n一\n\n二', true)).toEqual([
    'callout🎁(paragraph(一)|paragraph(二))'
  ])
  expect(blocks('<callout emoji="🎁">一', true)).toEqual(['callout🎁(paragraph(一))'])
  expect(blocks('<grid>', true)).toEqual(['grid()'])
  expect(blocks(COLUMNS.slice(0, COLUMNS.indexOf('右') + 1), true)).toEqual([
    'grid(column(paragraph(左))|column(list(listItem(paragraph(右)))))'
  ])
  expect(blocks('<callout> 是一个标签\n\n下一段', true)).toEqual([
    'paragraph(<callout>| 是一个标签)',
    'paragraph(下一段)'
  ])
})

it('knows which lines a block takes', () => {
  const processor = unified().use(remarkParse).use(remarkEmbedTags)
  const [, block] = processor.parse(`前\n\n${COLUMNS}\n\n后`).children
  expect(block).toMatchObject({
    position: { start: { line: 3, column: 1, offset: 3 }, end: { line: 14, column: 8 } },
    children: [
      { position: { start: { line: 4 }, end: { line: 8, column: 10 } } },
      { position: { start: { line: 9 }, end: { line: 13 } } }
    ]
  })
})
