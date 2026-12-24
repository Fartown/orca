// The looks a Feishu document gives its text, as the editor and the preview draw them.
import { defineFixture } from '../component-fixtures/component-fixture'
import MarkdownPreview from '@/components/editor/markdown-preview/surface/MarkdownPreview'
import RichMarkdownEditor from '@/components/editor/rich-markdown/instance/RichMarkdownEditor'

const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300" viewBox="0 0 600 300"><rect width="600" height="300" fill="#DCE8FF"/><circle cx="300" cy="150" r="90" fill="#3370FF"/></svg>`

const content = `# 发布检查

请在 <span style="color: rgb(216,57,49)">**周五** 之前</span>完成<ins>灰度验证</ins>，<span style="background-color: rgba(255,246,122,0.8)">逾期顺延一周</span>，负责人<span style="color: rgb(36,91,219); background-color: rgba(183,237,177,0.8)">见下表</span>。

飞书的七种字色：<span style="color: rgb(216,57,49)">红</span>、<span style="color: rgb(222,120,2)">橙</span>、<span style="color: rgb(220,155,4)">黄</span>、<span style="color: rgb(46,161,33)">绿</span>、<span style="color: rgb(36,91,219)">蓝</span>、<span style="color: rgb(100,37,208)">紫</span>、<span style="color: rgb(143,149,158)">灰</span>；写名字的：<span style="color: red">red</span>、<span style="color: blue">blue</span>、<span style="color: black">black</span>、<span style="color: nothing">nothing</span>；套在一起：<span style="background-color: rgba(186,206,253,0.7)">蓝底里的<span style="color: rgb(216,57,49)">红字</span>和<span style="background-color: rgba(251,191,188,1)">红底</span></span>。

<div align="center">

## 居中的标题

居中的 <ins>一段</ins> 正文

</div>

<div align="right">

靠右的落款

</div>

- <ins>整项</ins>下划线

| 环节 <ins>线</ins> | 状态 |
| --- | --- |
| 灰度 | <span style="color: rgb(46,161,33)">通过</span> |

<img src="images/order.svg" alt="缩小到一半" width="300"/>

行内的 <img src="images/order.svg" width="40"/> 小图，<ins>没有结束的标签照原样显示。
`

const readFiles = (): void => {
  window.api.fs.readFile = async () => ({
    content: btoa(picture),
    isBinary: true,
    isImage: true,
    mimeType: 'image/svg+xml'
  })
}

/** Until every picture is there. */
const untilShown = async (frame: HTMLElement): Promise<void> => {
  const isShown = (): boolean =>
    frame.querySelectorAll('img').length === 2 &&
    [...frame.querySelectorAll('img')].every((image) => image.naturalWidth > 0)
  for (let waited = 0; waited < 10_000 && !isShown(); waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

const noop = (): void => undefined

export const inRichEditor = defineFixture({
  width: 760,
  setup: readFiles,
  render: () => (
    <div className="flex h-[860px] flex-col">
      <RichMarkdownEditor
        fileId="text-looks"
        viewStateId="text-looks"
        content={content}
        filePath="/docs/release.md"
        worktreeId=""
        scrollCacheKey="text-looks-rich"
        onContentChange={noop}
        onDirtyStateHint={noop}
        onSave={noop}
      />
    </div>
  ),
  interact: untilShown
})

export const inPreview = defineFixture({
  width: 760,
  setup: readFiles,
  render: () => (
    <div className="flex h-[860px] flex-col">
      <MarkdownPreview
        content={content}
        filePath="/docs/release.md"
        scrollCacheKey="text-looks-preview"
      />
    </div>
  ),
  interact: untilShown
})
