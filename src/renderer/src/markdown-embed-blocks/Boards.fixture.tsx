// Boards as each Markdown surface draws them: fences, tags, pictures of their own, replies, comments.
import type { ReactNode } from 'react'
import { defineFixture } from '../component-fixtures/component-fixture'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import MarkdownPreview from '@/components/editor/markdown-preview/surface/MarkdownPreview'
import RichMarkdownEditor from '@/components/editor/rich-markdown/instance/RichMarkdownEditor'
import { getPRCommentPresentationClasses } from '@/components/right-sidebar/checks-panel/comments/pr-comment-presentation'
import { reviewCommentMarkdown } from '@/components/right-sidebar/checks-panel/comments/review-comment-markdown'

const card = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="96" viewBox="0 0 320 96">
  <rect x="1" y="1" width="318" height="94" rx="10" fill="#EEF3FF" stroke="#3370FF" stroke-width="2"/>
  <circle cx="48" cy="48" r="22" fill="#3370FF"/>
  <text x="84" y="44" font-size="16" font-family="sans-serif" fill="#1F2329">订单服务</text>
  <text x="84" y="66" font-size="12" font-family="sans-serif" fill="#646A73">order-service · 3 个实例</text>
</svg>`

// Wider than any of these places, on its own background, with a link in it.
const wide = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="240" viewBox="0 0 960 240">
  <title>下单链路</title>
  <rect width="960" height="240" fill="#F5F6F7"/>
  <rect x="20" y="90" width="200" height="60" rx="8" fill="#3370FF"/>
  <rect x="380" y="90" width="200" height="60" rx="8" fill="#7B61FF"/>
  <rect x="740" y="90" width="200" height="60" rx="8" fill="#00B578"/>
  <path d="M220 120h160M580 120h160" stroke="#8F959E" stroke-width="2"/>
  <text x="120" y="126" text-anchor="middle" font-size="16" font-family="sans-serif" fill="#fff">客户端</text>
  <text x="480" y="126" text-anchor="middle" font-size="16" font-family="sans-serif" fill="#fff">网关</text>
  <a href="#orders"><text x="840" y="126" text-anchor="middle" font-size="16" font-family="sans-serif" fill="#fff">订单服务</text></a>
</svg>`

// Drawn for a white page: its text would be lost on a dark one.
const forWhitePage = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="90" viewBox="0 0 320 90">
  <rect x="10" y="30" width="110" height="46" rx="8" fill="#DCE8FF"/>
  <text x="32" y="58" font-size="14" font-family="sans-serif" fill="#1F2329">订单服务</text>
  <path d="M120 53h110" stroke="#666" stroke-width="2"/>
  <text x="140" y="46" font-size="12" font-family="sans-serif" fill="#444">创建订单</text>
  <text x="10" y="18" font-size="13" font-family="sans-serif" fill="#222">图是照着白底配的色</text>
</svg>`

const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="10" fill="#00B578"/>
</svg>`

const FILES: Record<string, string> = {
  '/docs/images/orders.svg': wide,
  '/docs/images/icon.svg': icon
}

const fence = (language: string, source: string): string => `\`\`\`${language}\n${source}\n\`\`\``

const flow = `flowchart LR
  A[客户端] --> B[网关] --> C[订单服务]
  B --> D[库存服务]`

const boardDocument = `# 下单链路

${fence('mermaid', flow)}

画板标签引用旁边的文件：

<whiteboard path="images/orders.svg"></whiteboard>

单独成段的图片：

![订单总览](images/orders.svg)

小图标还是图片：

![图标](images/icon.svg)

${fence('svg', forWhitePage)}

写错的图按源码显示：

${fence('svg', '这里写的是一段普通文字。')}
`

const base64Of = (text: string): string =>
  btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''))

const readFiles = (): void => {
  window.api.fs.readFile = async ({ filePath }) => {
    const content = FILES[filePath]
    if (content === undefined) {
      throw new Error(`ENOENT: ${filePath}`)
    }
    // The way every host sends a picture.
    return { content: base64Of(content), isBinary: true, isImage: true, mimeType: 'image/svg+xml' }
  }
}

/** A canvas's code comes with the first board; the shot waits until every one is drawn. */
const untilDrawn =
  (boards: number) =>
  async (frame: HTMLElement): Promise<void> => {
    const drawn = (): number => frame.querySelectorAll('[data-board=drawn]').length
    for (let waited = 0; waited < 20_000 && drawn() < boards; waited += 100) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }

const noop = (): void => undefined

export const inPreview = defineFixture({
  width: 760,
  setup: readFiles,
  render: () => (
    <div className="flex h-[1500px] flex-col">
      <MarkdownPreview
        content={boardDocument}
        filePath="/docs/boards.md"
        scrollCacheKey="boards-preview"
      />
    </div>
  ),
  interact: untilDrawn(4)
})

const steps = Array.from({ length: 24 }, (_, index) => index + 1)

// Three pages long as drawn: the document shows part of it at a time, paper the whole of it.
const tall = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="2880" viewBox="0 0 600 2880">
  <title>发布流程</title>
  ${steps.map((step) => `<rect x="150" y="${step * 120 - 100}" width="300" height="70" rx="8" fill="#DCE8FF" stroke="#3370FF"/><text x="300" y="${step * 120 - 58}" text-anchor="middle" font-size="20" font-family="sans-serif" fill="#1F2329">第 ${step} 步</text>`).join('\n  ')}
</svg>`

export const tallInPreview = defineFixture({
  width: 760,
  render: () => (
    <div className="flex h-[1500px] flex-col">
      <MarkdownPreview
        content={`# 发布流程\n\n${fence('svg', tall)}\n\n流程图后面的正文。`}
        filePath="/docs/release.md"
        scrollCacheKey="boards-tall"
      />
    </div>
  ),
  interact: untilDrawn(1)
})

export const inRichEditor = defineFixture({
  width: 760,
  setup: readFiles,
  render: () => (
    <div className="flex h-[2100px] flex-col">
      <RichMarkdownEditor
        fileId="boards"
        viewStateId="boards"
        content={boardDocument}
        filePath="/docs/boards.md"
        worktreeId=""
        scrollCacheKey="boards-rich"
        onContentChange={noop}
        onDirtyStateHint={noop}
        onSave={noop}
      />
    </div>
  ),
  interact: untilDrawn(3)
})

const reply = `下单链路改成这样：

${fence('svg', wide)}

服务卡片的样式：

${fence('svg', card)}

${fence('mermaid', flow)}

其他语言的围栏还是代码：

${fence('ts', 'const order = await createOrder(cart)')}`

const Surface = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className="bg-background p-3 pt-10 text-foreground">{children}</div>
)

// The document variant is what chat replies and plugin Markdown use.
export const inChatReply = defineFixture({
  width: 420,
  render: () => (
    <Surface>
      <CommentMarkdown content={reply} variant="document" className="text-[13px] leading-relaxed" />
    </Surface>
  ),
  interact: untilDrawn(3)
})

export const whileChatReplyStreams = defineFixture({
  width: 420,
  render: () => (
    <Surface>
      <CommentMarkdown
        content={reply}
        variant="document"
        renderMermaid={false}
        renderDrawnMermaidSource={() => null}
        className="text-[13px] leading-relaxed"
      />
    </Surface>
  )
})

export const inReviewComment = defineFixture({
  width: 360,
  render: () => (
    <Surface>
      <div className="rounded-lg border border-border bg-card p-4 text-[13px] leading-relaxed">
        <CommentMarkdown
          content={reply}
          extension={reviewCommentMarkdown}
          className={getPRCommentPresentationClasses('cards').commentBodyMarkdown}
        />
      </div>
    </Surface>
  ),
  interact: untilDrawn(3)
})
