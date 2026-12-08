import { useEffect, useState, type ReactNode } from 'react'
import { MessageSquare, MessageSquarePlus, SquareSplitVertical, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'

// Frames for the recommendation fixtures: a chromeless terminal pane and a chat view, as in the app.
const TRANSCRIPT: { tone: 'user' | 'agent' | 'meta'; text: string }[] = [
  { tone: 'meta', text: '~/shop  feat/order-export' },
  { tone: 'user', text: '> 运营要按下单时间导出订单，先看看现在的导出接口怎么写的' },
  { tone: 'agent', text: '⏺ 现有导出在 src/order/export.ts，只能按订单状态筛选，一次返回全部。' },
  { tone: 'user', text: '> 加上时间范围，分页返回，CSV 字段按运营给的表来' },
  {
    tone: 'agent',
    text: '⏺ 已改 src/order/export.ts 和 export.test.ts：按下单时间筛选，每页 500 条。'
  },
  { tone: 'user', text: '> ' }
]

const paint = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

async function chinese(): Promise<void> {
  await loadRendererUiLanguage('zh')
  useAppStore.setState(({ settings }) =>
    settings ? { settings: { ...settings, uiLanguage: 'zh' } } : {}
  )
  for (let attempt = 0; i18n.language !== 'zh' && attempt < 120; attempt++) {
    await paint()
  }
  await paint()
}

/** Real components translate at render, so switch to Chinese before mounting them. */
export function ZhReady({ children }: { children: ReactNode }): React.JSX.Element | null {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    void chinese().then(() => setReady(true))
  }, [])
  return ready ? <>{children}</> : null
}

/** Waits for the Chinese render, then for `selector` (a lazy card) and popover animations. */
export async function settleFixture(frame: HTMLElement, selector?: string): Promise<void> {
  for (
    let attempt = 0;
    (frame.childElementCount === 0 || i18n.language !== 'zh') && attempt < 240;
    attempt++
  ) {
    await paint()
  }
  for (let attempt = 0; selector && !document.querySelector(selector) && attempt < 240; attempt++) {
    await paint()
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    await paint()
  }
  await new Promise((resolve) => setTimeout(resolve, 400))
}

/** Clicks the first button whose text includes `text`, anywhere in the document. */
export function clickButton(text: string): void {
  const button = [...document.querySelectorAll('button')].find((candidate) =>
    candidate.textContent?.includes(text)
  )
  button?.click()
}

function isDark(): boolean {
  return document.documentElement.classList.contains('dark')
}

export function FixtureTerminalPane({
  chip,
  height = 320
}: {
  chip: ReactNode
  height?: number
}): React.JSX.Element {
  return (
    <div
      className="relative overflow-hidden rounded-md border border-border bg-background"
      style={{ height }}
    >
      <div className="px-1 pt-1 font-mono text-[13px] leading-5 whitespace-pre">
        {TRANSCRIPT.map((line, at) => (
          <div
            key={at}
            className={line.tone === 'user' ? 'text-foreground' : 'text-muted-foreground'}
          >
            {line.text}
          </div>
        ))}
      </div>
      <div
        className="pane-title-overlay-layer"
        data-pane-title-surface={isDark() ? 'dark' : 'light'}
      >
        <div className="pane-title-bar" data-active-pane="" data-chromeless="">
          <div className="pane-title-main flex min-w-0 flex-1 self-stretch" />
          <div className="pane-title-actions flex shrink-0 items-center">
            {chip}
            <Button type="button" variant="pane-title" size="icon-xs" aria-label="handoff">
              <MessageSquarePlus className="size-3" />
            </Button>
            <Button type="button" variant="pane-title" size="icon-xs" aria-label="chat">
              <MessageSquare className="size-3" />
            </Button>
            <Button type="button" variant="pane-title" size="icon-xs" aria-label="split">
              <SquareSplitVertical className="size-3" />
            </Button>
            <Button type="button" variant="pane-title-close" size="icon-xs" aria-label="close">
              <X className="size-3" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function FixtureChatPane({ chip }: { chip: ReactNode }): React.JSX.Element {
  return (
    <div className="relative h-[300px] overflow-hidden rounded-md border border-border bg-background">
      <div className="pane-title-bar" data-chromeless="" data-active-pane="">
        <div className="pane-title-actions ml-auto flex items-center">{chip}</div>
      </div>
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-12 text-sm">
        <div className="self-end rounded-lg bg-muted px-3 py-2 text-foreground">
          运营要按下单时间导出订单，先看看现在的导出接口怎么写的
        </div>
        <p className="text-foreground">现有导出只能按订单状态筛选，一次返回全部。</p>
        <div className="self-end rounded-lg bg-muted px-3 py-2 text-foreground">
          加上时间范围，分页返回，CSV 字段按运营给的表来
        </div>
        <p className="text-foreground">已改导出接口和测试：按下单时间筛选，每页 500 条。</p>
      </div>
    </div>
  )
}
