// svg and plantuml fences as each Markdown surface draws them: drawn, repaired, refused, enlarged.
import type { ReactNode } from 'react'
import { defineFixture } from '../component-fixtures/component-fixture'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { getPRCommentPresentationClasses } from '@/components/right-sidebar/checks-panel/comments/pr-comment-presentation'
import { reviewCommentMarkdown } from '@/components/right-sidebar/checks-panel/comments/review-comment-markdown'
import { MarkdownDiagramEmbedBlock } from './MarkdownDiagramEmbedBlock'

const card = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="96" viewBox="0 0 320 96">
  <rect x="1" y="1" width="318" height="94" rx="10" fill="#EEF3FF" stroke="#3370FF" stroke-width="2"/>
  <circle cx="48" cy="48" r="22" fill="#3370FF"/>
  <text x="84" y="44" font-size="16" font-family="sans-serif" fill="#1F2329">订单服务</text>
  <text x="84" y="66" font-size="12" font-family="sans-serif" fill="#646A73">order-service · 3 个实例</text>
</svg>`

const wide = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="120" viewBox="0 0 960 120">
  <rect width="960" height="120" fill="#F5F6F7"/>
  <rect x="20" y="30" width="200" height="60" rx="8" fill="#3370FF"/>
  <rect x="380" y="30" width="200" height="60" rx="8" fill="#7B61FF"/>
  <rect x="740" y="30" width="200" height="60" rx="8" fill="#00B578"/>
  <path d="M220 60h160M580 60h160" stroke="#8F959E" stroke-width="2"/>
  <text x="120" y="66" text-anchor="middle" font-size="16" font-family="sans-serif" fill="#fff">客户端</text>
  <text x="480" y="66" text-anchor="middle" font-size="16" font-family="sans-serif" fill="#fff">网关</text>
  <text x="840" y="66" text-anchor="middle" font-size="16" font-family="sans-serif" fill="#fff">订单服务</text>
</svg>`

const handWritten = `<svg width="240" height="60" viewBox="0 0 240 60">
  <rect width="240" height="60" rx="8" fill="#FFF3E0" stroke="#FF8800"/>
  <text x="16" y="36" font-size="14" font-family="sans-serif" fill="#1F2329">没写命名空间&nbsp;&nbsp;也能显示</text>
</svg>`

const sequence = `@startuml
actor 用户
participant 客户端
participant 订单服务
database 订单库
用户 -> 客户端: 点击下单
客户端 -> 订单服务: 创建订单
订单服务 -> 订单库: 写入订单
订单库 --> 订单服务: 写入成功
alt 库存充足
  订单服务 --> 客户端: 返回订单号
else 库存不足
  订单服务 --> 客户端: 返回缺货
end
客户端 --> 用户: 展示结果
@enduml`

const classes = `class Order {
  +id: string
  +total(): number
}
class OrderLine {
  +sku: string
  +quantity: number
}
class Customer
Order "1" *-- "many" OrderLine
Customer "1" --> "many" Order : places`

const themed = `@startuml
!theme cerulean
Alice -> Bob: themed
Bob --> Alice: ok
@enduml`

const broken = `@startuml
Alice -> Bob: hello
this line is not plantuml at all ::
@enduml`

const standardLibrary = `@startuml
!include <C4/C4_Container>
Person(user, "用户")
@enduml`

function Case({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <div className="markdown-body">{children}</div>
    </section>
  )
}

function drawnCount(frame: HTMLElement): number {
  return frame.querySelectorAll('.mermaid-block > svg > image, .mermaid-error').length
}

/** PlantUML draws after its engine loads; the shot waits until every block has settled. */
async function untilDrawn(frame: HTMLElement, blocks: number): Promise<void> {
  for (let waited = 0; waited < 20_000 && drawnCount(frame) < blocks; waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

export const svgFences = defineFixture({
  width: 480,
  render: () => (
    <div className="flex flex-col gap-5 bg-background p-4 text-foreground">
      <Case title="svg：按原始尺寸">
        <MarkdownDiagramEmbedBlock language="svg" source={card} />
      </Case>
      <Case title="svg：比栏宽，缩到栏宽">
        <MarkdownDiagramEmbedBlock language="svg" source={wide} />
      </Case>
      <Case title="svg：漏写命名空间、用了空格实体">
        <MarkdownDiagramEmbedBlock language="svg" source={handWritten} />
      </Case>
      <Case title="svg：内容不是 SVG">
        <MarkdownDiagramEmbedBlock language="svg" source={'这里写的是一段普通文字，\n不是 SVG。'} />
      </Case>
    </div>
  )
})

export const plantUmlSequence = defineFixture({
  width: 480,
  render: () => (
    <div className="flex flex-col gap-5 bg-background p-4 text-foreground">
      <Case title="plantuml：时序图">
        <MarkdownDiagramEmbedBlock language="plantuml" source={sequence} />
      </Case>
    </div>
  ),
  interact: (frame) => untilDrawn(frame, 1)
})

export const plantUmlLaidOut = defineFixture({
  width: 480,
  render: () => (
    <div className="flex flex-col gap-5 bg-background p-4 text-foreground">
      <Case title="plantuml：类图，没写起止标记">
        <MarkdownDiagramEmbedBlock language="plantuml" source={classes} />
      </Case>
      <Case title="plantuml：用了主题">
        <MarkdownDiagramEmbedBlock language="plantuml" source={themed} />
      </Case>
    </div>
  ),
  interact: (frame) => untilDrawn(frame, 2)
})

export const plantUmlRefused = defineFixture({
  width: 480,
  render: () => (
    <div className="flex flex-col gap-5 bg-background p-4 text-foreground">
      <Case title="plantuml：语法错误">
        <MarkdownDiagramEmbedBlock language="plantuml" source={broken} />
      </Case>
      <Case title="plantuml：引用标准库（不支持）">
        <MarkdownDiagramEmbedBlock language="plantuml" source={standardLibrary} />
      </Case>
    </div>
  ),
  interact: (frame) => untilDrawn(frame, 2)
})

const labelsForWhitePage = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="90" viewBox="0 0 320 90">
  <rect x="10" y="30" width="110" height="46" rx="8" fill="#DCE8FF"/>
  <text x="32" y="58" font-size="14" font-family="sans-serif" fill="#1F2329">订单服务</text>
  <path d="M120 53h110" stroke="#666" stroke-width="2"/>
  <text x="140" y="46" font-size="12" font-family="sans-serif" fill="#444">创建订单</text>
  <text x="10" y="18" font-size="13" font-family="sans-serif" fill="#222">图是照着白底配的色</text>
</svg>`

const paleFills = `@startuml
rectangle "客户端" #E3F2FD
rectangle "服务端" #FFF3E0 {
  component "订单" #C8E6C9
}
"客户端" --> "订单"
@enduml`

// Each must read in both themes: on its own page where this one would hide its text.
export const inColoursOfItsOwn = defineFixture({
  width: 420,
  render: () => (
    <div className="space-y-4 bg-background p-3 text-foreground">
      <Case title="svg：深色字，没有底色">
        <MarkdownDiagramEmbedBlock language="svg" source={labelsForWhitePage} />
      </Case>
      <Case title="svg：有自己的底色">
        <MarkdownDiagramEmbedBlock language="svg" source={card} />
      </Case>
      <Case title="plantuml：自己配了浅色块">
        <MarkdownDiagramEmbedBlock language="plantuml" source={paleFills} />
      </Case>
    </div>
  ),
  interact: (frame) => untilDrawn(frame, 3)
})

const fence = (language: string, source: string): string => `\`\`\`${language}\n${source}\n\`\`\``

const comment = `下单链路改成这样：

${fence('plantuml', sequence)}

服务卡片的样式：

${fence('svg', card)}

其他语言的围栏还是代码：

${fence('ts', 'const order = await createOrder(cart)')}`

// The document variant is what chat replies and plugin Markdown use.
export const inChatReply = defineFixture({
  width: 420,
  render: () => (
    <div className="bg-background p-3 text-foreground">
      <CommentMarkdown
        content={comment}
        variant="document"
        className="text-[13px] leading-relaxed"
      />
    </div>
  ),
  interact: (frame) => untilDrawn(frame, 2)
})

export const whileChatReplyStreams = defineFixture({
  width: 420,
  render: () => (
    <div className="bg-background p-3 text-foreground">
      <CommentMarkdown
        content={comment}
        variant="document"
        renderMermaid={false}
        keepMermaidSourceWhilePending
        className="text-[13px] leading-relaxed"
      />
    </div>
  )
})

export const inReviewComment = defineFixture({
  width: 360,
  render: () => (
    <div className="bg-background p-3 text-foreground">
      <div className="rounded-lg border border-border bg-card p-4 text-[13px] leading-relaxed">
        <CommentMarkdown
          content={comment}
          extension={reviewCommentMarkdown}
          className={getPRCommentPresentationClasses('cards').commentBodyMarkdown}
        />
      </div>
    </div>
  ),
  interact: (frame) => untilDrawn(frame, 2)
})

export const enlarged = defineFixture({
  width: 720,
  render: () => (
    <div className="h-[520px] bg-background p-4 text-foreground">
      <div className="markdown-body">
        <MarkdownDiagramEmbedBlock language="svg" source={wide} />
      </div>
    </div>
  ),
  interact: (frame) => {
    frame.querySelector<HTMLElement>('.cursor-zoom-in')?.click()
  }
})
