import { expect, test } from 'vitest'
import type { Code, RootContent } from 'mdast'
import { parseGrowingMobileMarkdownTree } from '../components/markdown/parsing/mobile-markdown-growing-tree'
import { parseMobileMarkdownTree } from '../components/markdown/parsing/mobile-markdown-tree'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg">\n\n<text>2 * 3</text></svg>'
const BOARD = `<whiteboard type="svg">\n${SVG}\n</whiteboard>`

/** The blocks of a document, each code block as its language and text. */
function read(blocks: readonly RootContent[]): unknown[] {
  return blocks.map((block) => {
    if (block.type === 'code') {
      return [block.lang, block.value]
    }
    if (block.type === 'list' || block.type === 'listItem' || block.type === 'blockquote') {
      return { [block.type]: read(block.children) }
    }
    return 'children' in block
      ? block.children.map((child) => ('value' in child ? child.value : child.type)).join('')
      : block.type
  })
}
const blocksOf = (source: string): unknown[] =>
  read(parseMobileMarkdownTree(source, false).children)

test('a tag is the fence that shows the same thing, wherever it stands', () => {
  expect(blocksOf(`前文\n${BOARD}\n\n后文`)).toEqual(['前文', ['svg', SVG], '后文'])
  expect(blocksOf('看 <whiteboard type="mermaid">graph TD</whiteboard> 这张')).toEqual([
    '看 ',
    ['mermaid', 'graph TD'],
    '这张'
  ])
  expect(blocksOf(`> ${BOARD.replaceAll('\n', '\n> ')}`)).toEqual([{ blockquote: [['svg', SVG]] }])
  expect(blocksOf(`- 图\n\n  ${BOARD.replaceAll('\n', '\n  ')}\n- 下一条`)).toEqual([
    { list: [{ listItem: ['图', ['svg', SVG]] }, { listItem: ['下一条'] }] }
  ])
  expect(
    blocksOf('<div>\n<whiteboard type="svg" path="@./a.svg"></whiteboard>\n</div>\n\n后文')
  ).toEqual([['embed-file-svg', './a.svg'], '后文'])
  expect(blocksOf('<html5-block path="@./app.html"/>\n<whiteboard token="abc"/>')).toEqual([
    ['embed-file-html-box', './app.html'],
    ['embed-in-feishu', '<whiteboard token="abc"/>']
  ])
})

test('a tag that is only written about stays the text it is', () => {
  expect(blocksOf('`<whiteboard token="abc"/>` 是标签')).toEqual([
    '<whiteboard token="abc"/> 是标签'
  ])
  expect(blocksOf('```html\n<whiteboard token="abc"/>\n```')).toEqual([
    ['html', '<whiteboard token="abc"/>']
  ])
  expect(blocksOf('没有结尾\n\n<whiteboard type="svg">\n\n后文')).toEqual(['没有结尾', '后文'])
})

test('a chat reply read as it arrives ends as the same blocks as read at once', () => {
  const reply = `先看图：\n\n${BOARD}\n\n再看页面：\n\n<html5-block>\n<style>*{margin:0}</style>\n\n<p>你好</p>\n</html5-block>\n`
  const whole = parseMobileMarkdownTree(reply, false, true).children
  let cache: Parameters<typeof parseGrowingMobileMarkdownTree>[0] = null
  const link = (): void => {}
  for (let length = 1; length <= reply.length; length += 1) {
    const grown = parseGrowingMobileMarkdownTree(cache, reply.slice(0, length), true, true, link)
    cache = grown.cache
    const open = grown.root.children.filter(
      (block): block is Code & { closed: boolean } => block.type === 'code' && 'closed' in block
    )
    // Until its end arrives a tag is code that still grows, never a half-drawn picture.
    expect(open.filter(({ closed }) => !closed).length).toBeLessThanOrEqual(1)
  }
  const { root } = parseGrowingMobileMarkdownTree(cache, reply, false, true, link)
  expect(read(root.children)).toEqual(read(whole))
  expect(read(whole)).toEqual([
    '先看图：',
    ['svg', SVG],
    '再看页面：',
    ['html-box', '<style>*{margin:0}</style>\n\n<p>你好</p>']
  ])
})
