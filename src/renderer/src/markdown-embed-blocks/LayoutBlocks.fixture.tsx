// The callouts and columns of a Feishu document, as each surface that shows Markdown draws them.
import { useEffect, useState, type ReactNode } from 'react'
import { defineFixture } from '../component-fixtures/component-fixture'
import { getActiveMarkdownExportPayload } from '@/components/editor/markdown/export/markdown-export-extract'
import MarkdownPreview from '@/components/editor/markdown-preview/surface/MarkdownPreview'
import RichMarkdownEditor from '@/components/editor/rich-markdown/instance/RichMarkdownEditor'
import { NativeChatMarkdown } from '@/components/native-chat/markdown/NativeChatMarkdown'
import { NativeChatMarkdownImageOwnerContext } from '@/components/native-chat/media/images/native-chat-markdown-image-owner'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { PAPER_WIDTH } from './page-sheets'

const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240"><rect width="480" height="240" fill="#4C88FF"/><circle cx="240" cy="120" r="70" fill="#DCE8FF"/></svg>`

const callout = (attributes: string, text: string): string =>
  `<callout${attributes && ` ${attributes}`}>\n\n${text}\n\n</callout>`

const grid = (...columns: [share: number, text: string][]): string =>
  `<grid>\n${columns
    .map(([share, text]) => `<column width-ratio="${share.toFixed(6)}">\n\n${text}\n\n</column>`)
    .join('\n')}\n</grid>`

const LONG =
  '这一段写得长一些，看看换行以后第二行从哪里开始，右边留多少空，行与行之间隔多少。'.repeat(3)
const SENTENCE = '左右排的时候，每一栏里的字在自己的宽度里换行，看看两栏之间隔多少。'

const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray']
const ICONS = ['💡', '🎁', '📌', '✅', '⚠️', '❗', '🚀']

const colors = `# 浅色底、同色边框

${COLORS.map((color, index) =>
  callout(
    `emoji="${ICONS[index]}" background-color="light-${color}" border-color="${color}"`,
    `light-${color}，边框 ${color}`
  )
).join('\n\n')}

# 深一档的底

${COLORS.map((color, index) =>
  callout(
    `emoji="${ICONS[index]}" background-color="medium-${color}" border-color="light-${color}"`,
    `medium-${color}`
  )
).join('\n\n')}

# 缺一样的时候

${callout('', '什么属性都没写')}

${callout('emoji="💡"', '只写了图标')}

${callout('emoji="💡" background-color="rgb(240,244,255)"', '只有底色')}

${callout('emoji="💡" border-color="rgb(142,224,133)"', '只有边框')}

${callout('emoji="💡" background-color="light-yellow" text-color="red"', '写了文字颜色 red')}
`

const callouts = `# 里面有很多内容

${callout(
  'emoji="📌" background-color="rgb(255,245,235)" border-color="rgb(255,186,107)"',
  `**重点**：${LONG}

第二段。

- 第一项
  - 子项
- 第二项

1. 编号一
2. 编号二

- [x] 做完
- [ ] 没做

最后一段。`
)}

高亮块后面的正文，看上下隔多少。

${callout(
  'emoji="🎁" background-color="light-blue" border-color="blue"',
  `### 标题打头

| 环节 | 状态 |
| --- | --- |
| 灰度 | 通过 |

![](images/picture.svg)

> 引用

最后一段，有<span style="color: rgb(36,91,219)">蓝字</span>、<span style="background-color: rgba(255,246,122,0.8)">黄底</span>、<span style="color: red">red</span>和<u>下划线</u>。`
)}
`

const columns = `# 分栏

分栏前面的正文。

${grid([0.5, `左栏。${SENTENCE}\n\n第二段。`], [0.5, `右栏。${SENTENCE}`])}

两栏，三比七：

${grid([0.3, `窄栏。${SENTENCE}`], [0.7, `### 宽栏的标题\n\n${SENTENCE}\n\n- 一\n- 二`])}

三栏，第一栏是图，第二栏是高亮块：

${grid(
  [0.34, '![](images/picture.svg)'],
  [
    0.33,
    callout(
      'emoji="💡" background-color="rgb(240,251,239)" border-color="rgb(142,224,133)"',
      '栏里的高亮块'
    )
  ],
  [0.33, '```js\nconst a = 1\n```']
)}

五栏：

${grid(...[1, 2, 3, 4, 5].map((n): [number, string] => [0.2, `第 ${n} 栏，字多一点看看`]))}

分栏后面的正文。
`

const long = `正文。

${callout(
  'emoji="📌" background-color="light-blue" border-color="blue"',
  Array.from({ length: 900 }, (_, index) => `第 ${index + 1} 段。${SENTENCE}`).join('\n\n')
)}

高亮块后面的正文。
`

const page = `<!doctype html>
<html><body style="margin:0;padding:12px;font:14px sans-serif;background:#eef3ff">
<b>网页块</b><p>本月 128 单</p>
</body></html>`

const embeds = `${callout(
  'emoji="💡" background-color="light-yellow" border-color="yellow"',
  '<whiteboard path="images/picture.svg"></whiteboard>'
)}

${grid(
  [0.34, '<whiteboard path="images/picture.svg"></whiteboard>'],
  [0.33, '<html5-block path="page.html"></html5-block>'],
  [0.33, `${SENTENCE}\n\n| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |`]
)}

${grid([0.5, '| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |'], [0.5, '```js\nconst a = 1\n```'])}
`

const CELL_COLORS = [
  ...COLORS,
  ...COLORS.map((color) => `light-${color}`),
  'medium-gray',
  'rgb(200,230,255)'
]

/** Tables that Markdown has no form for, as they come from Feishu: on one line, with nothing between the tags. */
const tables = `# 表格

合并的格子和垂直对齐：

<table><colgroup><col width="150"/><col width="150"/><col width="150"/></colgroup><thead><tr><th background-color="medium-gray">环节</th><th colspan="2" background-color="medium-gray">负责人和进度</th></tr></thead><tbody><tr><td rowspan="2" vertical-align="middle">灰度</td><td>甲<br/>乙<br/>丙</td><td vertical-align="bottom" background-color="light-green">通过</td></tr><tr><td colspan="2" align="center">第二行的两格<ins>合在一起</ins></td></tr><tr><td>上线</td><td vertical-align="top"><span style="color: rgb(216,57,49)">周五</span>之前</td><td background-color="light-yellow"><b>等通知</b></td></tr></tbody></table>

格子里有别的内容：

<table><tbody><tr><td><ul><li>第一条</li><li>第二条<ul><li>子条</li></ul></li></ul></td><td><ol><li>先灰度</li><li>再全量</li></ol></td><td><img src="images/picture.svg" width="160"/></td></tr><tr><td><p>第一段</p><p>第二段</p></td><td><a href="https://example.com">链接</a> 和 <code>代码</code></td><td><callout emoji="📌" background-color="light-blue" border-color="blue"><p>格子里的高亮块</p></callout></td></tr></tbody></table>

十六种底色：

<table><tbody>${Array.from(
  { length: 4 },
  (_, row) =>
    `<tr>${CELL_COLORS.slice(row * 4, row * 4 + 4)
      .map((color) => `<td background-color="${color}">${color}</td>`)
      .join('')}</tr>`
).join('')}</tbody></table>

表格后面的正文。
`

const small = (cell: string): string =>
  `<table><tbody><tr><td rowspan="2">甲</td><td background-color="light-blue">${cell}</td></tr><tr><td>乙</td></tr></tbody></table>`

const tablesAround = `表格前面的字挨着表格
${small('前后都没有空行')}
后面的字也挨着

1. 第一步

   ${small('列表里，前面有空行')}

2. 第二步
   ${small('列表里，前面没有空行')}

> ${small('引用里')}

${callout('', small('高亮块里'))}

${small('<whiteboard type="svg"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 60"><rect x="10" y="10" width="100" height="40" rx="8" fill="#dbeafe" stroke="#3b82f6"/><text x="36" y="35" font-size="14">画板</text><path d="M110 30h80" stroke="#64748b"/><rect x="190" y="10" width="100" height="40" rx="8" fill="#dcfce7" stroke="#22c55e"/></svg></whiteboard>')}
`

const drawing = (name: string): string =>
  `<whiteboard type="svg" path="@./${name}.svg"></whiteboard>`

const cells = `表格前面的正文。

<table><tbody><tr><td>左边${drawing('甲')}</td><td>右边${drawing('乙')}</td></tr><tr><td>第二行只有字</td><td>第二行${drawing('丙')}</td></tr></tbody></table>

表格后面的正文。

| 列一 | 列二 |
| --- | --- |
| 字 | ${drawing('丁')} |

最后一段。
`

const base64Of = (text: string): string =>
  btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''))

const readFiles = (): void => {
  window.api.fs.readFile = async ({ filePath }) =>
    filePath.endsWith('.html')
      ? { content: page, isBinary: false }
      : {
          content: base64Of(picture),
          isBinary: true,
          isImage: true,
          mimeType: 'image/svg+xml'
        }
}

const settled = async (frame: HTMLElement): Promise<void> => {
  for (let waited = 0; waited < 10_000 && !frame.querySelector('.orca-callout'); waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const hasPage = frame.querySelector('[data-page-block]') !== null
  await new Promise((resolve) => setTimeout(resolve, hasPage ? 4000 : 600))
}

const noop = (): void => undefined

const surface = (children: ReactNode): React.JSX.Element => (
  <div className="flex h-[860px] flex-col">{children}</div>
)

const preview = (content: string, width = 860) =>
  defineFixture({
    width,
    setup: readFiles,
    render: () =>
      surface(
        <MarkdownPreview content={content} filePath="/docs/a.md" scrollCacheKey="layout-preview" />
      ),
    interact: settled
  })

const NOTED = ['第二段。', '第二项', '右栏。', '栏里的高亮块']
const NOTED_CELLS = ['./甲.svg', './乙.svg', './丙.svg', './丁.svg', '表格后面的正文。']

const quotes = `前面一段普通文字。

> 引用的第一段
>
> 引用的第二段，写得长一些，看看换行以后离右边的按钮有多远。${LONG}
>
> - 引用里的一项
>
> | 甲 | 乙 |
> | --- | --- |
> | 丙 | 丁 |

> [!NOTE]
> 提示块里的一段

${callout('emoji="💡" background-color="light-blue"', '> 高亮块里的引用')}

后面一段普通文字。
`
const NOTED_QUOTES = [
  '前面一段普通文字。',
  '引用的第一段',
  '引用的第二段',
  '引用里的一项',
  '提示块里的一段',
  '高亮块里的引用',
  '后面一段普通文字。'
]

/** With a note on some blocks, and the button to add one on the block that is pointed at. */
const reviewed = (content: string, width = 1180, noted = NOTED) => {
  const lines = content.split('\n')
  const worktree = makeWorktree({ id: 'repo::/docs', repoId: 'repo', path: '/docs' })
  const diffComments = noted.flatMap((text) => {
    const line = lines.findIndex((written) => written.includes(text)) + 1
    return line === 0
      ? []
      : [
          {
            id: text,
            worktreeId: worktree.id,
            filePath: 'a.md',
            source: 'markdown' as const,
            lineNumber: line,
            selectedText: text,
            body: `说明「${text}」`,
            createdAt: 1,
            side: 'modified' as const
          }
        ]
  })
  return defineFixture({
    width,
    store: { worktreesByRepo: { repo: [{ ...worktree, hostId: 'local', diffComments }] } },
    setup: readFiles,
    render: () =>
      surface(
        <MarkdownPreview
          content={content}
          filePath="/docs/a.md"
          sourceWorktreeId={worktree.id}
          scrollCacheKey="layout-reviewed"
          markdownAnnotationsEnabled
        />
      ),
    interact: async (frame) => {
      await settled(frame)
      frame.querySelectorAll<HTMLElement>('.markdown-annotation-add').forEach((button) => {
        button.style.opacity = '1'
      })
    }
  })
}

const editor = (content: string, width = 860) =>
  defineFixture({
    width,
    setup: readFiles,
    render: () =>
      surface(
        <RichMarkdownEditor
          fileId="layout"
          viewStateId="layout"
          content={content}
          filePath="/docs/a.md"
          worktreeId=""
          scrollCacheKey="layout-rich"
          onContentChange={noop}
          onDirtyStateHint={noop}
          onSave={noop}
        />
      ),
    interact: settled
  })

const PRINTED = {
  id: 'printed',
  filePath: '/docs/a.md',
  relativePath: 'a.md',
  worktreeId: '',
  language: 'markdown',
  isDirty: false,
  mode: 'edit' as const
}

/** The page that is printed. */
const printed = (content: string) =>
  defineFixture({
    width: PAPER_WIDTH,
    store: { openFiles: [PRINTED] },
    setup: readFiles,
    render: () =>
      surface(
        <MarkdownPreview content={content} filePath="/docs/a.md" scrollCacheKey="layout-printed" />
      ),
    interact: async (frame) => {
      await settled(frame)
      const payload = await getActiveMarkdownExportPayload({ fileId: PRINTED.id, root: frame })
      const page = document.createElement('iframe')
      page.style.cssText = `position:fixed;top:0;left:0;width:${PAPER_WIDTH}px;height:900px;background:#fff`
      page.srcdoc = payload?.html ?? ''
      frame.append(page)
      await new Promise((resolve) => page.addEventListener('load', resolve, { once: true }))
    }
  })

export const colorsInPreview = preview(colors)
export const calloutInPreview = preview(callouts)
export const columnsInPreview = preview(columns)
export const narrowPreview = preview(columns, 600)
/** Where the second of the pieces it is drawn in starts. */
export const longCalloutInPreview = defineFixture({
  width: 860,
  render: () =>
    surface(<MarkdownPreview content={long} filePath="/docs/a.md" scrollCacheKey="layout-long" />),
  interact: async (frame) => {
    await settled(frame)
    for (let tries = 0; tries < 10; tries += 1) {
      frame.querySelector('.orca-callout > :last-child')?.scrollIntoView({ block: 'center' })
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
})
export const reviewedCallout = reviewed(callouts)
export const reviewedColumns = reviewed(columns)
export const reviewedCalloutNarrow = reviewed(callouts, 700)
export const reviewedColumnsNarrow = reviewed(columns, 700)
export const embedsInPreview = preview(embeds)
export const reviewedEmbeds = reviewed(embeds)
export const reviewedCells = reviewed(cells, 1180, NOTED_CELLS)
export const reviewedCellsNarrow = reviewed(cells, 700, NOTED_CELLS)
export const reviewedQuotes = reviewed(quotes, 1180, NOTED_QUOTES)
export const reviewedQuotesNarrow = reviewed(quotes, 700, NOTED_QUOTES)
export const embedsInEditor = editor(embeds)
export const colorsInEditor = editor(colors)
export const calloutInEditor = editor(callouts)
export const columnsInEditor = editor(columns)
export const narrowEditor = editor(columns, 600)
export const tablesInPreview = preview(tables)
export const tablesInEditor = editor(tables)
export const tablesAroundInPreview = preview(tablesAround)
export const tablesAroundInEditor = editor(tablesAround)
export const calloutPrinted = printed(callouts)
export const tablesPrinted = printed(tables)
export const columnsPrinted = printed(columns)
export const embedsPrinted = printed(embeds)

const OWNER = { fileLinkContext: null, runtimeContext: null, isVisible: true, sessionId: 'fixture' }

/** A reply that arrives a little at a time. */
function Arriving({ content }: { content: string }): React.JSX.Element {
  const [end, setEnd] = useState(0)
  useEffect(() => {
    if (end < content.length) {
      const timer = setTimeout(() => setEnd(end + 40), 5)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [content, end])
  return <NativeChatMarkdown content={content.slice(0, end)} variant="document" streaming />
}

const chat = (content: string) =>
  defineFixture({
    width: 760,
    render: () => (
      <NativeChatMarkdownImageOwnerContext value={OWNER}>
        <div className="bg-background p-4 text-[13px] text-foreground">
          <Arriving content={content.replaceAll('![](images/picture.svg)', '图')} />
        </div>
      </NativeChatMarkdownImageOwnerContext>
    ),
    interact: async (frame) => {
      await settled(frame)
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
  })

export const calloutInChat = chat(callouts)
export const columnsInChat = chat(columns)
export const tablesInChat = chat(tables)
