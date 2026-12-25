import { expect, it } from 'vitest'
import { writeFeishuBoardFile } from './feishu-board-file'
import { feishuDocumentToMarkdown, readFeishuResources } from './feishu-document-to-markdown'
import { markdownToFeishuDocument } from './markdown-to-feishu-document'

const [BOARD, BLANK, TOP, CELL] = ['Board', 'Blank', 'Top', 'Cell'].map((name) =>
  `${name}Token`.padEnd(27, '0')
)

const RED = 'rgb(216,57,49)'

const FETCHED = [
  '<title id="d">周报: 一 &amp; 二</title><h1 id="a1">一</h1>',
  `<whiteboard id="a2" token="${BOARD}"></whiteboard><whiteboard token="${BLANK}"></whiteboard>`,
  '<html5-block alt="图表" data-ref="html5_1"></html5-block>',
  `<img align="center" caption="说明&#xA;" width="300" height="200" scale="1.000000" src="${TOP}"/>`,
  `<grid><column width-ratio="0.500000"><img align="right" caption="格&#xA;" width="300" height="200" scale="0.500000" src="${CELL}"/></column></grid>`,
  '<h2 align="center">居中</h2><p align="center">第一行<br/><u>第二行</u></p>',
  `<p>用 &lt;div&gt; 和 Map&lt;K&gt;，<b>粗</b><b><u>粗线</u></b><u> 线 </u><u><code>a|b</code></u><span text-color="${RED}">红</span></p>`,
  '<p>1. 不是列表<br/>- 也不是 &amp;lt;</p>',
  '<ul><li>项<ul><li>子</li></ul></li></ul><ol><li seq="3">三</li><li>四<pre lang="js"><code>a\n\n```</code></pre></li></ol>',
  '<checkbox done="true">做完</checkbox><checkbox done="false">没做</checkbox>',
  '<callout emoji="💡" background-color="rgb(255,245,235)"><p><b>重点：</b>看</p></callout>',
  `<table><thead><tr><th><p>a|b</p></th><th><p>二</p></th></tr></thead><tbody><tr><td><p>一</p><p>行</p></td><td><p><span background-color="${RED}">底</span></p></td></tr></tbody></table>`,
  `<table><colgroup><col width="80"/></colgroup><tbody><tr><td colspan="2" background-color="${RED}"><p>合<u>并</u></p></td></tr></tbody></table>`,
  '<bookmark id="b" name="站点" href="https://example.com/?a=1&amp;b"></bookmark>',
  `<pre lang="md"><code>![说明](https://feishu.cn/file/${TOP})\n&lt;whiteboard token="${BOARD}"&gt;&lt;/whiteboard&gt;</code></pre>`
].join('')

const SAVED = `---
title: "周报: 一 & 二"
---

# 一

<whiteboard type="svg" path="@./周报 一/board-1.svg"></whiteboard>

<whiteboard type="blank"></whiteboard>

<html5-block alt="图表" path="@./周报 一/page-1.html"></html5-block>

![说明](周报%20一/image-1.jpg)

<grid>
<column width-ratio="0.500000">

<div align="right">

<img src="周报%20一/image-2.jpg" alt="格" width="150"/>

</div>

</column>
</grid>

<div align="center">

## 居中

第一行  
<ins>第二行</ins>

</div>

用 \\<div> 和 Map\\<K>，**粗**<ins>**粗线** 线 \`a|b\`</ins><span style="color: ${RED}">红</span>

1\\. 不是列表  
\\- 也不是 &amp;lt;

- 项
  - 子

3. 三
4. 四

   \`\`\`\`js
   a

   \`\`\`
   \`\`\`\`

- [x] 做完
- [ ] 没做

<callout emoji="💡" background-color="rgb(255,245,235)">

**重点：**看

</callout>

| a\\|b | 二 |
| --- | --- |
| 一<br/>行 | <span style="background-color: ${RED}">底</span> |

<table><colgroup><col width="80"/></colgroup><tbody><tr><td colspan="2" background-color="${RED}">合<ins>并</ins></td></tr></tbody></table>

<bookmark name="站点" href="https://example.com/?a=1&amp;b"></bookmark>

\`\`\`md
![说明](https://feishu.cn/file/${TOP})
<whiteboard token="${BOARD}"></whiteboard>
\`\`\`
`

it('saves a Feishu document with what it shows and how it looks', () => {
  expect(readFeishuResources(FETCHED)).toEqual({
    title: '周报: 一 & 二',
    pages: ['html5_1'],
    boards: [BOARD, BLANK],
    images: [TOP, CELL]
  })
  const saved = feishuDocumentToMarkdown(FETCHED, {
    pages: new Map([['html5_1', '周报 一/page-1.html']]),
    boards: new Map([
      [BOARD, '周报 一/board-1.svg'],
      [BLANK, null]
    ]),
    images: new Map([
      [TOP, '周报 一/image-1.jpg'],
      [CELL, '周报 一/image-2.jpg']
    ])
  })
  expect(saved).toBe(SAVED)
  // What could not be saved keeps its place in Feishu.
  const left = feishuDocumentToMarkdown(FETCHED, NOTHING_SAVED)
  expect(left).toContain(`<whiteboard token="${BOARD}"></whiteboard>`)
  expect(left).toContain('<html5-block alt="图表" data-ref="html5_1"></html5-block>')
  expect(left).toContain(`![说明](https://feishu.cn/file/${TOP})`)
})

it('writes the title as a heading unless the text has one as large', () => {
  const fetched = '<title>周报 *一*</title><h2>二</h2><p>正文</p>'
  const content = '# 周报 \\*一\\*\n\n## 二\n\n正文\n'
  expect(feishuDocumentToMarkdown(fetched, NOTHING_SAVED)).toBe(content)
  const text = '## 二\n\n正文\n'
  expect(push(content)).toMatchObject({ title: '周报 *一*', content: text, left: [] })
  expect(push(`---\ntitle: 周报 *一*\nstatus: 草稿\n---\n${content}`)).toMatchObject({
    title: '周报 *一*',
    content: text,
    left: ['front matter: Feishu shows none, so only its title is used']
  })
})

it('keeps a first heading that is not the title, or not only the title', () => {
  const first = (markdown: string, title: string | null = null) => {
    const upload = markdownToFeishuDocument(markdown, NO_FILES, title)
    return [upload.title, upload.content]
  }
  expect(first('# 一\n\n文\n', '别的')).toEqual(['别的', '# 一\n\n文\n'])
  expect(first('# 一\n\n# 二\n')).toEqual([null, '# 一\n\n# 二\n'])
  expect(first('文\n\n# 一\n')).toEqual([null, '文\n\n# 一\n'])
  expect(first('# [![图](https://example.com/a.png)](https://example.com) 一\n')).toEqual([
    '一',
    '![图](https://example.com/a.png)\n'
  ])
  expect(first('# 一\n\n    代码\n')).toEqual(['一', '    代码\n'])
})

const PLAIN = '<svg xmlns="http://www.w3.org/2000/svg"/>'
const NATIVE = writeFeishuBoardFile(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
  { nodes: [{ id: 'a1:1', type: 'text_shape', width: 10, height: 10 }] },
  new Map()
)

const DAMAGED = '<svg><metadata id="feishu-whiteboard">{"nodes":[null]}</metadata><g/></svg>'

const FILES: Record<string, string> = {
  '周报#1 5%/board-1.svg': NATIVE,
  '周报%231/page-1.html': '<p>按文件名</p>',
  '旧 图.svg': PLAIN,
  'damaged.svg': DAMAGED,
  'large.html': '国'.repeat(200 * 1024),
  '周报 一/board-1.svg': NATIVE,
  '周报 一/page-1.html': '<p>图表</p>',
  'plain.svg': PLAIN
}

const NO_FILES = { readText: () => null, imageProblem: () => null }
const NOTHING_SAVED = { pages: new Map(), boards: new Map(), images: new Map() }
const push = (markdown: string) =>
  markdownToFeishuDocument(markdown, {
    readText: (path) => FILES[path] ?? null,
    imageProblem: (path) => (path.endsWith('.jpg') ? null : 'there is no such file')
  })

it('gives a saved document back to Feishu', () => {
  const { title, content, files, boards, left } = push(SAVED)

  expect(title).toBe('周报: 一 & 二')
  expect(content).toBe(`# 一

<whiteboard type="blank"></whiteboard>

<whiteboard type="blank"></whiteboard>

<html5-block path="@./files/1/page-1.html"></html5-block>

![说明](@./files/2/image-1.jpg)

<grid>
<column width-ratio="0.500000">



<img align="right" path="@./files/3/image-2.jpg" width="150" caption="格"/>



</column>
</grid>



<div></div><h2 align="center">居中</h2>

<div></div><p align="center">第一行<br/><u>第二行</u></p>



用 \\<div> 和 Map\\<K>，**粗**<u>**粗线** 线 \`a|b\`</u><span text-color="${RED}">红</span>

1\\. 不是列表  
\\- 也不是 &lt;

- 项
  - 子

3. 三
4. 四

   \`\`\`\`js
   a

   \`\`\`
   \`\`\`\`

- [x] 做完
- [ ] 没做

<callout emoji="💡" background-color="rgb(255,245,235)">

**重点：**看

</callout>

| a\\|b | 二 |
| --- | --- |
| 一<br/>行 | <span background-color="${RED}">底</span> |

<table><colgroup><col width="80"/></colgroup><tbody><tr><td colspan="2" background-color="${RED}">合<u>并</u></td></tr></tbody></table>

<bookmark name="站点" href="https://example.com/?a=1&amp;b"></bookmark>

\`\`\`md
![说明](https://feishu.cn/file/${TOP})
<whiteboard token="${BOARD}"></whiteboard>
\`\`\`
`)
  expect(files).toEqual([
    { path: 'files/1/page-1.html', kind: 'page', text: '<p>图表</p>' },
    { path: 'files/2/image-1.jpg', kind: 'copy', of: '周报 一/image-1.jpg' },
    { path: 'files/3/image-2.jpg', kind: 'copy', of: '周报 一/image-2.jpg' }
  ])
  expect(boards.map(({ kind, label }) => [kind, label])).toEqual([
    ['native', 'whiteboard 1 (周报 一/board-1.svg)'],
    ['blank', 'whiteboard 2']
  ])
  expect(left).toEqual([])
})

it('puts Markdown written for Orca in the form Feishu takes, and says what it leaves out', () => {
  const { title, content, files, boards, left } = push(`---
title: 计划
---
\`\`\`html-box
<b>\`\`</b>
\`\`\`

![图](plain.svg)

字 ![小图](plain.svg) 字[^1]

![空格 [1]](<a b(1).jpg>) ![没有](none.png)

\`\`\`mermaid
graph TD
\`\`\`

[^1]: 脚注
`)

  expect(title).toBe('计划')
  expect(content).toBe(`<html5-block path="@./files/1/page.html"></html5-block>

<whiteboard type="blank"></whiteboard>

<div></div><p>字 </p><whiteboard type="blank"></whiteboard><p> 字[1]</p>

<div></div><img path="@./files/2/a-b-1-.jpg" caption="空格 [1]"/><p> 没有</p>

<whiteboard type="blank"></whiteboard>

\\[1\\] 脚注
`)
  expect(files.map(({ path, kind }) => [path, kind])).toEqual([
    ['files/1/page.html', 'page'],
    ['files/2/a-b-1-.jpg', 'copy']
  ])
  expect(boards).toEqual([
    { kind: 'code', language: 'svg', code: PLAIN, label: 'whiteboard 1 (plain.svg)' },
    { kind: 'code', language: 'svg', code: PLAIN, label: 'whiteboard 2 (plain.svg)' },
    { kind: 'code', language: 'mermaid', code: 'graph TD', label: 'whiteboard 3' }
  ])
  expect(left).toEqual(['none.png: there is no such file'])
})

it('sends the file a tag names, whatever is in its name, and never another one', () => {
  const { files, boards, left } = push(`<whiteboard path="@./周报#1 5%/board-1.svg"></whiteboard>

<html5-block path="@./周报%231/page-1.html"></html5-block>

<whiteboard path="旧%20图.svg"></whiteboard>

![图](旧%20图.svg#top)
`)
  expect(boards.map(({ kind, label }) => [kind, label])).toEqual([
    ['native', 'whiteboard 1 (周报#1 5%/board-1.svg)'],
    ['code', 'whiteboard 3 (旧 图.svg)']
  ])
  expect(files).toEqual([{ path: 'files/1/page-1.html', kind: 'page', text: '<p>按文件名</p>' }])
  expect(left).toEqual(['whiteboard 2 (旧%20图.svg): there is no such file'])
})

it('sends the rest of a document when one part of it cannot go', () => {
  const svg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(PLAIN)}`
  const { content, boards, left } = push(`<whiteboard path="gone.svg"></whiteboard>

<whiteboard path="damaged.svg"></whiteboard>

<html5-block path="gone.html"></html5-block>

<html5-block path="large.html"></html5-block>

![坏的](data:image/svg+xml;base64,%%%) ![好的](${svg})

<whiteboard token="${BOARD}"></whiteboard>

尾
`)
  expect(content).toBe(`<whiteboard type="blank"></whiteboard>





<div></div><p>坏的 </p><whiteboard type="blank"></whiteboard>

<whiteboard type="blank"></whiteboard>

尾
`)
  expect(boards).toEqual([
    {
      kind: 'native',
      board: { svg: DAMAGED, nodes: [], images: new Map() },
      label: 'whiteboard 2 (damaged.svg)'
    },
    { kind: 'code', language: 'svg', code: PLAIN, label: 'whiteboard 4' },
    { kind: 'copy', token: BOARD, label: 'whiteboard 5' }
  ])
  expect(left).toEqual([
    'whiteboard 1 (gone.svg): there is no such file',
    'web page 1 (gone.html): there is no such file',
    'web page 2 (large.html): Feishu takes web pages of up to 500 KB',
    'whiteboard 3: it is damaged'
  ])
})

const written = (markdown: string): string => push(markdown).content

// Feishu drops a picture in a mark or a link, and the words after one in a paragraph or heading.
it('keeps every picture, and the words around it, whatever they are in', () => {
  const [A, B] = ['A.jpg', 'B.jpg'].map((name) => `![${name[0]}](${name})`)
  const [a, b] = ['A', 'B'].map(
    (name, index) => `<img path="@./files/${index + 1}/${name}.jpg" caption="${name}"/>`
  )
  const link = '<a href="https://example.com">'
  expect(written(`[${A}${B}](https://example.com)`)).toBe(`<div></div>${a}${b}`)
  expect(written(`甲 [乙 **丙 ${A} 丁**](https://example.com) 戊`)).toBe(
    `<div></div><p>甲 ${link}乙 <b>丙 </b></a></p>${a}<p>${link}<b> 丁</b></a> 戊</p>`
  )
  expect(written(`> ## ${A} 甲 ${B} 乙\n> 丙`)).toBe(
    `> <div></div>${a}<h2>甲  乙</h2>${b}\n> \n> 丙`
  )
  expect(
    written(`<p align="center"><a href="https://example.com"><img src="A.jpg"> 甲</a></p>`)
  ).toBe(`<div></div><img path="@./files/1/A.jpg"/><p align="center">${link} 甲</a></p>`)
  expect(written(`| 甲 | 乙 |\n| --- | :---: |\n| **${A}** 丙 \\| 丁 | 戊 |`)).toBe(
    `<div></div><table><thead><tr><th><p>甲</p></th><th><p align="center">乙</p></th></tr></thead><tbody><tr><td>${a}<p> 丙 | 丁</p></td><td><p align="center">戊</p></td></tr></tbody></table>`
  )
  expect(written(`${A}\n\n甲\n`)).toBe('![A](@./files/1/A.jpg)\n\n甲\n')
})

// In a list written as Markdown, Feishu drops the words that come after any other block.
it('keeps the words of a list that follow something else in an item', () => {
  expect(
    written(`3. 甲

   \`\`\`js
   if (a < b) {

     c()
   \`\`\`

   **乙** \\*
4. 丙
   - [x] 丁 ![A](A.jpg) 戊

     <whiteboard></whiteboard>

     己
## 庚
`)
  ).toBe(
    '<div></div><ol><li seq="3">甲<pre lang="js"><code>if (a &lt; b) {<br/><br/>  c()</code></pre><p align="left"><b>乙</b> *</p></li><li>丙<checkbox done="true">丁 <img path="@./files/1/A.jpg" caption="A"/><p align="left"> 戊</p><p align="left"><whiteboard type="blank"></whiteboard></p><p align="left">己</p></checkbox></li></ol>\n\n## 庚\n'
  )
  // Links outside of it still lead where it says.
  expect(
    written('- 甲 ![A](A.jpg)\n\n  [手册]: https://example.com/a\n  "标题"\n\n[看][手册]\n')
  ).toBe(
    '[手册]: https://example.com/a "标题"\n\n<div></div><ul><li>甲 <img path="@./files/1/A.jpg" caption="A"/></li></ul>\n\n[看][手册]\n'
  )
  const plain = '- 甲\n  - 乙\n\n    ```\n    丙\n    ```\n- 丁\n'
  expect(written(plain)).toBe(plain)
})

it('writes Markdown so that Feishu loses none of its words', () => {
  // It drops a space between two marks, and what is in a `div`.
  expect(written('**粗** `码` [链 *斜* ~~删~~](https://example.com) 尾')).toBe(
    '**粗**<span> </span>`码`<span> </span>[链 *斜*<span> </span>~~删~~](https://example.com) 尾'
  )
  expect(written('<div>\n甲\n</div>\n\n乙 <div>丙</div>')).toBe('甲\n\n\n乙 丙')
  expect(written('<div align="center">\n\n**一** a&lt;b\n二\n\n- 三\n\n</div>\n')).toBe(
    '<div></div><p align="center"><b>一</b> a&lt;b<br/>二</p>\n\n- 三\n\n\n'
  )
  expect(written('<div align="right">\n\n<p>一</p>\n\n</div>\n')).toBe(
    '<p align="right">一</p>\n\n\n'
  )
  // It shows what a comment says.
  expect(written('甲 <!-- 一 --> 乙\n\n<!--\n二\n\n三\n-->\n\n丙')).toBe('甲  乙\n\n\n\n丙')
  // It shows entities as they are written, and ends no star beside a mark and a letter.
  expect(written('a &lt; b &amp; c &#42; `&lt;` *斜：*字')).toBe(
    'a \\< b & c \\* `&lt;`<span> </span><em>斜：</em>字'
  )
  expect(written('<ins>插</ins> <s>删</s> <span style="color:#f00;top:0">红</span>')).toBe(
    '<u>插</u><span> </span><del>删</del><span> </span><span text-color="rgb(255,0,0)">红</span>'
  )
  // One picture source fails the whole document.
  expect(
    written(
      '<picture>\n<source srcset="b.png">\n<a href="x"><img src="./c.jpg" align="left"></a>\n</picture>'
    )
  ).toBe('<div></div><img path="@./files/1/c.jpg" align="left"/>')
})
