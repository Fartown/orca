// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { MarkdownPreviewBody } from '@/components/editor/markdown-preview/render-tree/MarkdownPreviewBody'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

const page = (name: string, indent = '') =>
  ['```html-box', `网页${name}`, '```'].map((line) => indent + line).join('\n')
const components = {}

/** Which pages of `before` are still the same elements in `after`, never taken out in between. */
async function untouched(before: string, after: string): Promise<string[]> {
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  const root = createRoot(host)
  const show = (content: string) =>
    act(async () => root.render(<MarkdownPreviewBody content={content} components={components} />))
  await show(before)
  const pages = Array.from(host.querySelectorAll('.language-html-box'))
  const handled: Node[] = []
  const watch = new MutationObserver((records) =>
    records.forEach(({ addedNodes, removedNodes }) => handled.push(...addedNodes, ...removedNodes))
  )
  watch.observe(host, { childList: true, subtree: true })
  await show(after)
  await new Promise((resolve) => setTimeout(resolve))
  const stayed = pages.filter(
    (element) => host.contains(element) && !handled.some((node) => node.contains(element))
  )
  // The order and the text are those of the new document.
  expect(host.textContent?.replace(/\s/g, '')).toBe(after.replace(/html-box|[\s`>#-]/g, ''))
  await act(async () => root.unmount())
  return stayed.map((element) => element.textContent?.trim() ?? '')
}

const [ONE, TWO, NEW] = ['一', '二', '新'].map((name) => page(name))

it.each([
  [
    'above both',
    `甲\n\n${ONE}\n\n乙\n\n${TWO}\n\n丙`,
    `甲\n\n新段\n\n## 新标题\n\n${NEW}\n\n${ONE}\n\n乙\n\n${TWO}\n\n丙`
  ],
  [
    'between them, and at the end',
    `${ONE}\n\n乙\n\n${TWO}`,
    `${ONE}\n\n乙\n\n${NEW}\n\n${TWO}\n\n丁`
  ],
  [
    'in a list',
    `- 甲\n- 乙\n\n${page('一', '  ')}\n- 丙\n\n${TWO}`,
    `- 甲\n- 新项\n- 乙\n\n${page('一', '  ')}\n- 丙\n\n${TWO}`
  ],
  [
    'in a quote',
    `> 甲\n>\n${page('一', '> ')}\n\n${TWO}`,
    `新段\n\n> 甲\n>\n> 新句\n>\n${page('一', '> ')}\n\n${TWO}`
  ],
  [
    'in the item of a page, and the one above it goes',
    `- 甲\n- 乙\n\n${page('一', '  ')}\n\n> 丙\n\n丁\n\n> 戊\n>\n${page('二', '> ')}`,
    `- 乙改\n\n${page('一', '  ')}\n\n> 戊改\n>\n${page('二', '> ')}`
  ]
])('lets pages run on while text is written %s', async (_, before, after) => {
  expect(await untouched(before, after)).toEqual(['网页一', '网页二'])
})
