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

  it('does not open a document it would write differently', () => {
    const source = '- 一\n\n  <html5-block>\n  <b>x</b>\n\n  </html5-block>'
    expect(getRichMarkdownRoundTripOutput(source)).not.toBe(source)
    expect(getMarkdownRichModeUnsupportedReason(source)).toBe('html-or-jsx')
  })
})
