import type { Nodes } from 'mdast'
import { expect, test } from 'vitest'
import { parseGrowingMobileMarkdownTree } from '../components/markdown/parsing/mobile-markdown-growing-tree'
import { parseMobileMarkdownTree } from '../components/markdown/parsing/mobile-markdown-tree'

/** What a node shows, in the names of what is around it, with the side a block is on. */
function read(node: Nodes): string {
  if ('value' in node) {
    return node.value
  }
  if (!('children' in node)) {
    return node.type
  }
  const isText = node.type === 'paragraph' || node.type === 'heading'
  const inside = node.children.map(read)
  const on = node.data && 'side' in node.data ? node.data.side : undefined
  const side = typeof on === 'string' ? `@${on}` : ''
  if (isText) {
    return `${inside.join('')}${side}`
  }
  const layout = node.type === 'blockquote' ? node.data?.layout?.name : undefined
  const colors = node.type === 'htmlSpan' ? (node.colors ?? node.tag) : undefined
  return `${colors ?? layout ?? node.type}(${inside.join(colors ? '' : ' ')})${side}`
}
const blocksOf = (source: string, isChat = false, growing = false): string[] =>
  parseMobileMarkdownTree(source, growing, isChat, undefined, !isChat).children.map(read)

const GRID = `<grid>
<column width-ratio="0.500000">

左

</column>
<column width-ratio="0.500000">

<callout emoji="💡">右</callout>

</column>
</grid>`

test('what is between two tags is one block, wherever the tags are', () => {
  const callout = '<callout emoji="💡">\n\n### 标题\n\n- 甲\n\n</callout>'
  expect(blocksOf(`前文\n\n${callout}\n\n${GRID}\n\n后文`)).toEqual([
    '前文',
    'callout(标题 list(listItem(甲)))',
    'grid(column(左) column(callout(右)))',
    '后文'
  ])
  // Without the blank lines HTML asks for, it is Markdown all the same.
  expect(blocksOf('前文\n<callout emoji="💡">\n### 标题\n- 甲\n</callout>\n后文')).toEqual([
    '前文',
    'callout(标题 list(listItem(甲)))',
    '后文'
  ])
  expect(blocksOf(`- 项\n\n  ${callout.replaceAll('\n', '\n  ')}`)).toEqual([
    'list(listItem(项 callout(标题 list(listItem(甲)))))'
  ])
})

test('tags inside other HTML lose none of the words around them', () => {
  expect(
    blocksOf(
      '<details><summary>标题</summary><grid>\n<column>左</column>\n<column>右</column></grid>尾</details>'
    )
  ).toEqual(['details(grid(column(左) column(右)) 尾)'])
  expect(blocksOf('<div>头<callout>甲</callout>尾</div>')).toEqual(['头', 'callout(甲)', '尾'])
  expect(blocksOf('<!-- <callout emoji="💡">藏着</callout> -->\n\n后文')).toEqual(['后文'])
})

test('a tag without the other one is not shown, and takes no block with it', () => {
  expect(blocksOf('前文\n\n<callout emoji="💡">\n\n后文')).toEqual(['前文', '后文'])
  expect(blocksOf('前文\n\n<grid>\n\n后文\n\n</column>')).toEqual(['前文', '后文'])
  expect(blocksOf('`<callout>` 是标签\n\n```html\n<grid>\n```')).toEqual([
    '<callout> 是标签',
    '<grid>'
  ])
})

test('a callout without an end holds the rest of a reply only while that is written', () => {
  const reply = '<callout emoji="💡">\n\n正文\n\n- 甲'
  expect(blocksOf(reply, true, true)).toEqual(['callout(正文 list(listItem(甲)))'])
  expect(blocksOf(reply, true)).toEqual(['正文', 'list(listItem(甲))'])
})

test('aligned HTML puts its blocks on a side, and none after it', () => {
  expect(
    blocksOf(
      '<div align="center">\n\n## 标题\n\n正文\n\n</div>\n\n<div align="right">右</div>\n\n后文'
    )
  ).toEqual(['标题@center', '正文@center', '右@right', '后文'])
  expect(blocksOf('<p align="center">没有结尾\n\n后文')).toEqual(['没有结尾@center', '后文'])
})

test('words in HTML look as they do in a paragraph', () => {
  const red = 'color: rgb(216,57,49)'
  const words = `<span style="${red}"><u>重点</u></span>和<b>粗<ins>线</ins></b>a<a href="b"><u>链</u></a>`
  const shown = `${red}(ins(重点))和strong(粗 ins(线))alink(ins(链))`
  expect(blocksOf(words)).toEqual([shown])
  for (const html of [
    `<div align="center">${words}</div>`,
    `<div align="center">\n    ${words}\n</div>`,
    `<div align="center">\n\n${words}\n\n</div>`,
    `<p align="center">${words}</p>`,
    `<h2 align="center">${words}</h2>`
  ]) {
    expect(blocksOf(html)).toEqual([`${shown}@center`])
  }
  expect(blocksOf('<div>\n    <u>\n        一<br/>\n        二\n    </u>\n</div>')).toEqual([
    'ins(一break二\n)'
  ])
  // Code has no looks in it, and a picture is not drawn among words with one.
  expect(blocksOf('<p><code><u>a</u></code><u>b</u></p>')).toEqual(['ains(b)'])
  expect(blocksOf('<p><u><img src="a.png"></u></p>')).toEqual(['image'])
})

test('a span keeps the colors it gives its text, up to its own end', () => {
  const red = 'color: rgb(216,57,49)'
  expect(blocksOf(`<span style="${red}">红 <span>里 **粗**</span> 红</span> 后 <u>线</u>`)).toEqual(
    [`${red}(红 里 strong(粗) 红) 后 ins(线)`]
  )
  expect(blocksOf(`<span style="${red}">没有结尾\n\n后文`)).toEqual([`${red}(没有结尾)`, '后文'])
  expect(blocksOf('<span style="font-size: 40px">大</span>')).toEqual(['大'])
})

test('a reply read as it arrives shows no tag, and ends as the same blocks as read at once', () => {
  const reply = `先说一句。

<callout emoji="💡" background-color="light-orange">

**重点**

- 甲

</callout>

${GRID}

<div align="center">

<span style="color: rgb(216,57,49)">红字</span>

</div>

后面的话。`
  const blocks = [
    '先说一句。',
    'callout(strong(重点) list(listItem(甲)))',
    'grid(column(左) column(callout(右)))',
    'color: rgb(216,57,49)(红字)@center',
    '后面的话。'
  ]
  let cache: Parameters<typeof parseGrowingMobileMarkdownTree>[0] = null
  const link = (): void => {}
  for (let length = 1; length <= reply.length; length += 1) {
    const grown = parseGrowingMobileMarkdownTree(cache, reply.slice(0, length), true, true, link)
    cache = grown.cache
    const arrived = grown.root.children.map(read).filter(Boolean)
    // A lone `<` could still be anything.
    expect(arrived.join('\n')).not.toMatch(/<[a-z/]/i)
    // What is above the last block is what it will be.
    expect(arrived.slice(0, -1)).toEqual(blocks.slice(0, Math.max(0, arrived.length - 1)))
  }
  const { root } = parseGrowingMobileMarkdownTree(cache, reply, false, true, link)
  expect(root.children.map(read)).toEqual(blocks)
  expect(blocksOf(reply, true)).toEqual(blocks)
})
