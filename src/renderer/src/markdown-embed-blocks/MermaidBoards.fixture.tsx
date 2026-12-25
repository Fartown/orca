// The same four Mermaid diagrams in every place of the app that draws them.
import { defineFixture } from '../component-fixtures/component-fixture'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import MermaidViewer from '@/components/editor/diagrams/MermaidViewer'
import MarkdownPreview from '@/components/editor/markdown-preview/surface/MarkdownPreview'
import RichMarkdownEditor from '@/components/editor/rich-markdown/instance/RichMarkdownEditor'
import { getPRCommentPresentationClasses } from '@/components/right-sidebar/checks-panel/comments/pr-comment-presentation'
import { reviewCommentMarkdown } from '@/components/right-sidebar/checks-panel/comments/review-comment-markdown'

const flow = `flowchart LR
  A([用户下单]) --> B{库存够吗}
  B -- 够 --> C[锁定库存]
  B -- 不够 --> D[提示缺货]
  subgraph 支付
    C --> E[创建支付单]
    E --> F{15 分钟内付款}
  end
  F -- 是 --> G[发货]
  F -- 否 --> H[释放库存]
  classDef warn fill:#FFECE8,stroke:#F54A45,color:#7A1F1B
  class D,H warn`

const sequence = `sequenceDiagram
  autonumber
  actor U as 用户
  participant W as 商城网页
  participant O as 订单服务
  participant P as 支付渠道
  U->>W: 提交订单
  W->>O: 创建订单
  O-->>W: 订单号
  loop 每 2 秒，最多 15 次
    W->>O: 查询支付结果
  end
  alt 付款成功
    P-->>O: 到账通知
    O-->>U: 开始发货
  else 超时
    O-->>U: 订单已取消
  end
  Note over O,P: 通知可能重复，按流水号去重`

const classes = `classDiagram
  class Order {
    +String id
    +Money total
    +pay() Payment
    +cancel() void
  }
  class OrderItem {
    +String sku
    +int count
  }
  class Payment {
    +String serial
    +PayState state
  }
  class CouponPayment
  Order "1" *-- "1..*" OrderItem : 包含
  Order "1" --> "0..1" Payment : 支付
  Payment <|-- CouponPayment`

const mindMap = `mindmap
  root((大促复盘))
    流量
      预热开屏
      会场曝光
    转化
      领券
      凑单
    履约
      仓库排班
      物流时效
    客诉
      退款慢
      发错货`

const fence = (source: string): string => `\`\`\`mermaid\n${source}\n\`\`\``

const all = `流程图：

${fence(flow)}

时序图：

${fence(sequence)}

类图：

${fence(classes)}

思维导图：

${fence(mindMap)}`

/** A canvas's code comes with the first board, and each kind of diagram with its own. */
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
  render: () => (
    <div className="flex h-[2300px] flex-col">
      <MarkdownPreview content={all} filePath="/docs/mermaid.md" scrollCacheKey="mermaid-preview" />
    </div>
  ),
  interact: untilDrawn(4)
})

export const inRichEditor = defineFixture({
  width: 760,
  render: () => (
    <div className="flex h-[2600px] flex-col">
      <RichMarkdownEditor
        fileId="mermaid"
        viewStateId="mermaid"
        content={all}
        filePath="/docs/mermaid.md"
        worktreeId=""
        scrollCacheKey="mermaid-rich"
        onContentChange={noop}
        onDirtyStateHint={noop}
        onSave={noop}
      />
    </div>
  ),
  interact: untilDrawn(4)
})

export const inChatReply = defineFixture({
  width: 420,
  render: () => (
    <div className="bg-background p-3 pt-10 text-foreground">
      <CommentMarkdown content={all} variant="document" className="text-[13px] leading-relaxed" />
    </div>
  ),
  interact: untilDrawn(4)
})

export const inReviewComment = defineFixture({
  width: 420,
  render: () => (
    <div className="bg-background p-3 pt-10 text-foreground">
      <div className="rounded-lg border border-border bg-card p-4 text-[13px] leading-relaxed">
        <CommentMarkdown
          content={all}
          extension={reviewCommentMarkdown}
          className={getPRCommentPresentationClasses('cards').commentBodyMarkdown}
        />
      </div>
    </div>
  ),
  interact: untilDrawn(4)
})

/** A `.mmd` file opened on its own. */
const asFile = (name: string, source: string) =>
  defineFixture({
    width: 760,
    render: () => (
      <div className="h-[640px] bg-background text-foreground">
        <MermaidViewer content={source} scrollCacheKey={`mermaid-file-${name}`} />
      </div>
    ),
    interact: untilDrawn(1)
  })

export const flowFile = asFile('flow', flow)
export const sequenceFile = asFile('sequence', sequence)
export const classFile = asFile('class', classes)
export const mindMapFile = asFile('mind-map', mindMap)
