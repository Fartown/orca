// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { getMarkdownRichModeUnsupportedReason } from '@/components/editor/markdown/render-mode/markdown-rich-mode'
import { getRichMarkdownRoundTripOutput } from '@/components/editor/markdown/render-mode/markdown-round-trip'
import { matchEmbedTag } from './embed-tags'

const PAGE = `<html5-block>
<!doctype html>
<h1>周报 | *不是强调*</h1>

<script>
const labels = {
  [key]: value,
}
show(\`共 \${labels[key][0]} 条\`, '</html5-block>')
</script>
\`\`\`
<details><summary>x</summary>

y</details>
</html5-block>`

const TABLE =
  '<table><tbody><tr><td rowspan="2">甲</td><td><ul><li>一</li></ul></td></tr><tr><td>a | *b*</td></tr></tbody></table>'

const WRITTEN: [string, string][] = [
  ['文件路径', '前文\n\n<html5-block path="@./周报.html"></html5-block>\n\n后文'],
  ['写在标签里的整页', `前文\n\n${PAGE}\n\n后文`],
  ['自闭合', '<whiteboard type="svg" path="@./a.svg"/>\n\n后文'],
  ['还在飞书里', '<whiteboard token="abc"></whiteboard>\n\n<html5-block data-ref="x" alt="名字">'],
  ['大写和没加引号的属性', '<HTML5-Block PATH=a.html></HTML5-Block>'],
  ['句子里', '看 <whiteboard type="mermaid" path="a.mmd"></whiteboard> 这张'],
  ['列表项', '- 一\n- <html5-block path="a.html"></html5-block>\n- 二'],
  ['列表项下面', '- 一\n  <whiteboard path="a.svg"/>\n- 二'],
  ['嵌套列表项下面', '- 一\n  - 二\n    <whiteboard path="a.svg"/>\n- 三'],
  ['编号列表项下面', '1. 一\n   <whiteboard path="a.svg"/>\n2. 二'],
  [
    '套着的编号列表项下面',
    '10. 一\n    1. 二\n       <html5-block path="a.html"></html5-block>\n11. 三'
  ],
  ['引用里的编号列表项下面', '> 1. 一\n>    <whiteboard path="a.svg"/>\n> 2. 二'],
  ['编号列表项下面的高亮块', '1. 一\n   <callout emoji="💡">\n   甲\n   </callout>\n2. 二'],
  ['编号列表项下面写在一行的高亮块', '1. 一\n   <callout emoji="💡">甲</callout>\n2. 二'],
  ['编号列表项下面写在一行的分栏', '1. 一\n   <grid><column>甲</column><column>乙</column></grid>'],
  [
    '编号列表项里的高亮块里的编号列表',
    '1. 一\n   <callout>\n   1. 甲\n   2. 乙\n   </callout>\n   <whiteboard path="a.svg"/>\n2. 二'
  ],
  ['编号列表后面的高亮块', '1. 一\n   1. 二\n   <callout>\n   甲\n   </callout>\n2. 三'],
  [
    '列表项下面的图片',
    '- 一\n  <img src="a.png" width="20"/>\n\n1. 二\n   <img src="a.png" width="20"/>\n   <img src="b.png"/>'
  ],
  ['表格', `前\n\n${TABLE}\n\n后`],
  ['挨着文字的表格', `前\n${TABLE}\n后`],
  ['同一行还有字的表格', `${TABLE} 后`],
  ['一行一个标签的表格', '前\n\n<table>\n  <tr>\n    <td>甲</td>\n  </tr>\n</table>\n\n后'],
  ['表格里的表格', `<table><tr><td>${TABLE}</td></tr></table>\n\n${TABLE}`],
  ['列表里的表格', `- 一\n  ${TABLE}\n- ${TABLE}\n\n1. 二\n\n   ${TABLE}\n2. 三\n   ${TABLE}`],
  ['引用和高亮块里的表格', `> ${TABLE}\n\n<callout emoji="💡">\n\n${TABLE}\n\n</callout>`],
  ['引用', '> 一\n>\n> <html5-block path="a.html"></html5-block>'],
  ['引用里的整页', '> <html5-block>\n> <b>x</b>\n>\n>   <i>y</i>\n> </html5-block>'],
  ['代码里', '```html\n<html5-block path="a"></html5-block>\n```\n\n`<whiteboard path="b"/>`'],
  ['普通 HTML', '<div align="center">\n\n文\n\n</div>\n\n<br>\n\na <kbd>b</kbd>']
]

describe('Feishu tags in the rich editor', () => {
  it.each(WRITTEN)('saves what it opened: %s', (_, source) => {
    expect(getRichMarkdownRoundTripOutput(source)).toBe(source)
    expect(getMarkdownRichModeUnsupportedReason(source)).toBeNull()
  })

  it('takes the marks of a quote out of the page in it', () => {
    expect(matchEmbedTag('> <html5-block>\n> <b>x</b>\n>\n> </html5-block>', 2)?.text).toBe(
      '<html5-block>\n<b>x</b>\n\n</html5-block>'
    )
  })

  it('takes a table with all that is in it, and none that an empty line cuts', () => {
    const outer = `<table><!-- </table> --><tr><td>${TABLE}</td></tr></table>`
    expect(matchEmbedTag(`前\n\n${outer}\n\n后`, 3)).toEqual({
      kind: 'block-html',
      end: 3 + outer.length,
      text: outer
    })
    expect(matchEmbedTag('<table><tr><td>\n\n甲\n\n</td></tr></table>', 0)).toBeNull()
    expect(matchEmbedTag('<table><tr><td>甲', 0)).toBeNull()
    expect(matchEmbedTag(`看 ${TABLE}`, 2)).toBeNull()
  })

  it('does not make code of what is in a callout that is too far in', () => {
    const tooFarIn = (above: string): string =>
      `- [ ] 一\n${above}      <callout>\n      字\n      </callout>`
    expect(getRichMarkdownRoundTripOutput(tooFarIn(''))).toBe(
      '- [ ] 一\n\n  <callout>\n  字\n  </callout>'
    )
    // Below an empty line it is code already, with the tags in it.
    expect(getMarkdownRichModeUnsupportedReason(tooFarIn('\n'))).toBe('html-or-jsx')
  })

  it('keeps the source of a page in a list as it is, however far in it was written', () => {
    const page = (indent: string): string =>
      ['<html5-block>', '<pre>', 'a', '  b', '</pre>', '</html5-block>']
        .map((line) => indent + line)
        .join('\n')
    const inside = page('  ').trimStart()
    expect(matchEmbedTag(`- 甲\n${page('    ')}`, 8)?.text).toBe(inside)
    expect(getRichMarkdownRoundTripOutput(`- 甲\n${page('    ')}`)).toBe(
      `- 甲\n  ${page('    ').trimStart()}`
    )
    expect(getMarkdownRichModeUnsupportedReason(`- 甲\n${page('    ')}`)).toBeNull()
  })

  it('puts the end of a callout where a list in it does not take it', () => {
    const written = (indent: string): string =>
      ['<callout>', '- 一', '  - 二', '</callout>'].map((line) => indent + line).join('\n')
    expect(getRichMarkdownRoundTripOutput(`甲\n\n${written('  ')}`)).toBe(`甲\n\n${written('')}`)
    expect(getRichMarkdownRoundTripOutput(`- 甲\n${written('    ')}`)).toBe(
      `- 甲\n${written('  ')}`
    )
  })

  it('keeps columns together that are right below the text of a numbered item', () => {
    const source = '1. 一\n   <grid><column>\n\n   左\n\n   </column></grid>\n2. 二'
    expect(getRichMarkdownRoundTripOutput(source)?.replace(/ +$/gm, '')).toBe(source)
  })

  it('does not open a document it would write differently', () => {
    const source = '- 一\n\n  <html5-block>\n  <b>x</b>\n\n  </html5-block>'
    expect(getRichMarkdownRoundTripOutput(source)).not.toBe(source)
    expect(getMarkdownRichModeUnsupportedReason(source)).toBe('html-or-jsx')
  })
})
