import type { Nodes, Root } from 'mdast'
import remarkParse from 'remark-parse'
import remend from 'remend'
import { unified } from 'unified'
import { expect, it } from 'vitest'
import {
  splitMarkdownTopLevelBlocks,
  type MarkdownBlockSplit
} from '@/components/comment-markdown/markdown-top-level-blocks'
import { chatMarkdownRemarkPlugins } from '../../../../shared/markdown/chat-markdown-pipeline'
import { withChatEmbedTags } from '../../../../shared/markdown-embed-blocks/chat-embed-tags'

const parser = unified().use(remarkParse).use(chatMarkdownRemarkPlugins)
const arrivingParser = unified()
  .use(remarkParse)
  .use(withChatEmbedTags(chatMarkdownRemarkPlugins.slice(1, -1), true))

const read = (node: Nodes): string =>
  node.type === 'code'
    ? `[${node.lang}] ${node.value}`
    : 'children' in node
      ? `${node.type}(${node.children.map(read).join('|')})`
      : 'value' in node
        ? node.value
        : node.type

function blocks(source: string, reader: typeof parser = parser): string[] {
  const tree: Root = reader.parse(source)
  reader.runSync(tree, source)
  return tree.children.map(read)
}
const arriving = (source: string): string[] => blocks(source, arrivingParser)

/** The blocks of a message that arrives `step` characters at a time. */
function streamed(
  source: string,
  step: number,
  onStep: (texts: string[]) => void = () => undefined
): string[] {
  let split: MarkdownBlockSplit | null = null
  for (let end = step; end < source.length + step; end += step) {
    split = splitMarkdownTopLevelBlocks(source.slice(0, end), split, true, (part) =>
      arrivingParser.parse(part)
    )
    onStep(split.blocks.map(({ text }) => text))
  }
  return split?.blocks.flatMap(({ text }) => arriving(text)) ?? []
}

const PAGE = `<!doctype html>
<style>
  b { color: red }
</style>

<h3>标题</h3>

- 不是列表，也不是公式 $x$

<script>
let s = "[a]: b"

console.log(\`x\`)
</script>`

it('reads the same blocks from a reply as it arrives and from the whole of it', () => {
  const reply = `先说一句。\n\n1. 甲\n2. 乙\n\n<html5-block>\n${PAGE}\n</html5-block>\n\n后面的话。\n\n<whiteboard path="@./a.svg"/>`
  const expected = [
    'paragraph(先说一句。)',
    'list(listItem(paragraph(甲))|listItem(paragraph(乙)))',
    `[html-box] ${PAGE}`,
    'paragraph(后面的话。)',
    '[embed-file-svg] ./a.svg'
  ]
  expect(blocks(reply)).toEqual(expected)
  for (const step of [1, 3, 7, 40]) {
    expect(streamed(reply, step)).toEqual(expected)
  }
})

it('takes a page that is still being written for one block, and a name in a sentence for text', () => {
  expect(blocks(`看：\n\n<html5-block>\n${PAGE.slice(0, 60)}`)).toEqual([
    'paragraph(看：)',
    `[html-box] ${PAGE.slice(0, 60)}`
  ])
  expect(blocks('用 <html5-block> 标签。\n\n下一段。')).toEqual([
    'paragraph(用 |<html5-block>| 标签。)',
    'paragraph(下一段。)'
  ])
})

it('keeps callouts and columns whole while they arrive, without a glimpse of their tags', () => {
  const reply = `先说一句。

<callout emoji="💡" background-color="light-orange">

**重点**

- 甲
- 乙

</callout>

两栏：

<grid>
<column width-ratio="0.500000">

左

</column>
<column width-ratio="0.500000">

<callout emoji="💡">右</callout>

</column>
</grid>

后面的话。`
  const expected = [
    'paragraph(先说一句。)',
    'layoutBlock(paragraph(strong(重点))|list(listItem(paragraph(甲))|listItem(paragraph(乙))))',
    'paragraph(两栏：)',
    'layoutBlock(layoutBlock(paragraph(左))|layoutBlock(layoutBlock(paragraph(右))))',
    'paragraph(后面的话。)'
  ]
  expect(blocks(reply)).toEqual(expected)
  for (const step of [1, 3, 7, 40]) {
    const shown = new Set<string>()
    const arrived = streamed(reply, step, (texts) => {
      const last = texts.at(-1) ?? ''
      const text = [...texts.slice(0, -1), remend(last)].flatMap(arriving).join('')
      shown.add(/<.*/s.exec(text)?.[0] ?? '')
    })
    expect(arrived).toEqual(expected)
    // A lone `<` after text could still be anything.
    expect([...shown].filter((text) => !/^<\)+$/.test(text))).toEqual([''])
  }
})

it('shows what is in a callout that has no end as any other text once the reply is over', () => {
  const reply = '<callout emoji="💡">\n\n正文\n\n后续'
  expect(arriving(reply)).toEqual(['layoutBlock(paragraph(正文)|paragraph(后续))'])
  expect(blocks(reply)).toEqual(['paragraph(正文)', 'paragraph(后续)'])
})
