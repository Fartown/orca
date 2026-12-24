import { expect, it } from 'vitest'
import { writeFeishuBoardFile } from './feishu-board-file'
import { feishuDocumentToMarkdown, readFeishuResources } from './feishu-document-to-markdown'
import { markdownToFeishuDocument } from './markdown-to-feishu-document'

const [BOARD, BLANK, TOP, CELL] = ['Board', 'Blank', 'Top', 'Cell'].map((name) =>
  `${name}Token`.padEnd(27, '0')
)

const FETCHED = `<title>周报: 一 &amp; 二</title>

# 一

<whiteboard token="${BOARD}"></whiteboard>

<whiteboard token="${BLANK}"></whiteboard>

<html5-block alt="图表" data-ref="html5_1"></html5-block>

![说明](https://feishu.cn/file/${TOP})

<grid><column width-ratio="0.500000"><img name="a.jpg" caption="格&#xA;" src="${CELL}"/></column></grid>

\`\`\`md
![说明](https://feishu.cn/file/${TOP})
<whiteboard token="${BOARD}"></whiteboard>
\`\`\`
`

const SAVED = `---
title: "周报: 一 & 二"
---

# 一

<whiteboard type="svg" path="@./周报 一/board-1.svg"></whiteboard>

<whiteboard type="blank"></whiteboard>

<html5-block alt="图表" path="@./周报 一/page-1.html"></html5-block>

![说明](周报%20一/image-1.jpg)

<grid><column width-ratio="0.500000"><img name="a.jpg" caption="格" src="周报%20一/image-2.jpg"/></column></grid>

\`\`\`md
![说明](https://feishu.cn/file/${TOP})
<whiteboard token="${BOARD}"></whiteboard>
\`\`\`
`

it('saves a Feishu document with the files it shows, leaving its code alone', () => {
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
  const nothing = { pages: new Map(), boards: new Map(), images: new Map() }
  expect(feishuDocumentToMarkdown(FETCHED, nothing)).toContain(
    FETCHED.slice(FETCHED.indexOf('# 一'))
  )
})

it('knows a title that Feishu writes as the only large heading', () => {
  const content = '# 周报 \\*一\\*\n\n## 二\n\n正文\n'
  expect(readFeishuResources(content).title).toBe('周报 *一*')
  const nothing = { pages: new Map(), boards: new Map(), images: new Map() }
  expect(feishuDocumentToMarkdown(content, nothing)).toBe(content)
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
  expect(first('# ![图](https://example.com/a.png) 一\n')).toEqual([
    '一',
    '# ![图](https://example.com/a.png) 一\n'
  ])
  expect(first('# 一\n\n    代码\n')).toEqual(['一', '    代码\n'])
})

const PLAIN = '<svg xmlns="http://www.w3.org/2000/svg"/>'
const NATIVE = writeFeishuBoardFile(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
  { nodes: [{ id: 'a1:1', type: 'text_shape', width: 10, height: 10 }] },
  new Map()
)

const FILES: Record<string, string> = {
  '周报 一/board-1.svg': NATIVE,
  '周报 一/page-1.html': '<p>图表</p>',
  'plain.svg': PLAIN
}

const NO_FILES = { readText: () => null, imageProblem: () => null }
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

<grid><column width-ratio="0.500000"><img path="@./files/3/image-2.jpg" caption="格" name="a.jpg"/></column></grid>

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
  expect(boards.map((board) => board?.nodes.length)).toEqual([1, 0])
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

[![链接](@./c.jpg)](https://example.com)

\`\`\`mermaid
graph TD
\`\`\`

[^1]: 脚注
`)

  expect(title).toBe('计划')
  expect(content).toBe(`<html5-block path="@./files/1/page.html"></html5-block>

<whiteboard type="svg" path="@./files/2/plain.svg"></whiteboard>

字 小图 字\\[1\\]

![空格 \\[1\\]](@./files/3/a-b-1-.jpg) 没有

![链接](@./files/4/c.jpg)

\`\`\`mermaid
graph TD
\`\`\`

\\[1\\] 脚注
`)
  expect(files.map(({ path, kind }) => [path, kind])).toEqual([
    ['files/1/page.html', 'page'],
    ['files/2/plain.svg', 'drawing'],
    ['files/3/a-b-1-.jpg', 'copy'],
    ['files/4/c.jpg', 'copy']
  ])
  expect(boards).toEqual([null, null])
  expect(left).toEqual([
    'plain.svg: Feishu shows a drawing only on lines of its own',
    'none.png: there is no such file'
  ])
})
